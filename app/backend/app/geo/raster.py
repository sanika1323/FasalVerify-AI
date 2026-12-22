"""GeoTIFF reading, inspection, clipping, alignment and writing without GDAL.

Reads tile by tile (or strip by strip), so a window or a decimated overview never needs the whole file in memory.
Compression: none, DEFLATE and LZMA work everywhere; LZW, JPEG, ZSTD, WebP and others need the `imagecodecs`
package (installed by requirements.txt). Georeferencing comes from the GeoTIFF tags in the file itself.
"""
from __future__ import annotations

import html
import math
from dataclasses import dataclass, field
from typing import Optional

import numpy as np
import tifffile

from .crs import CRS, UnsupportedCRS, WGS84, from_epsg, transform


class RasterError(ValueError):
    pass


@dataclass
class Affine:
    """x = a*col + b*row + c ;  y = d*col + e*row + f   (pixel corner convention)."""
    a: float; b: float; c: float; d: float; e: float; f: float

    def xy(self, col, row):
        col = np.asarray(col, dtype="float64"); row = np.asarray(row, dtype="float64")
        return self.a * col + self.b * row + self.c, self.d * col + self.e * row + self.f

    def colrow(self, x, y):
        det = self.a * self.e - self.b * self.d
        if det == 0:
            raise RasterError("The raster's geotransform is not invertible.")
        x = np.asarray(x, dtype="float64") - self.c; y = np.asarray(y, dtype="float64") - self.f
        return (self.e * x - self.b * y) / det, (-self.d * x + self.a * y) / det

    @property
    def rotated(self) -> bool:
        return abs(self.b) > 1e-12 or abs(self.d) > 1e-12

    def shifted(self, col0: float, row0: float) -> "Affine":
        x, y = self.xy(col0, row0)
        return Affine(self.a, self.b, float(x), self.d, self.e, float(y))

    def to_list(self):
        return [float(v) for v in (self.a, self.b, self.c, self.d, self.e, self.f)]


@dataclass
class RasterInfo:
    width: int
    height: int
    bands: int
    dtype: str
    georeferenced: bool
    crs: Optional[CRS] = None
    crs_error: Optional[str] = None
    transform: Optional[Affine] = None
    nodata: Optional[float] = None
    photometric: str = ""
    compression: str = ""
    tiled: bool = False
    overviews: int = 0
    band_names: list = field(default_factory=list)
    scales: list = field(default_factory=list)
    offsets: list = field(default_factory=list)
    citation: str = ""
    stored_segments: int = -1
    total_segments: int = -1

    @property
    def usable(self) -> bool:
        return self.georeferenced and self.crs is not None and self.transform is not None

    def resolution(self):
        t = self.transform
        return (math.hypot(t.a, t.d), math.hypot(t.b, t.e)) if t else None

    def bounds_native(self):
        t = self.transform
        cols = np.array([0, self.width, self.width, 0]); rows = np.array([0, 0, self.height, self.height])
        x, y = t.xy(cols, rows)
        return [float(x.min()), float(y.min()), float(x.max()), float(y.max())]

    def footprint_lonlat(self, n: int = 24):
        """Densified outline in lon/lat (closed ring)."""
        w, h = self.width, self.height
        s = np.linspace(0, 1, n)
        cols = np.concatenate([s * w, np.full(n, w), (1 - s) * w, np.zeros(n)])
        rows = np.concatenate([np.zeros(n), s * h, np.full(n, h), (1 - s) * h])
        x, y = self.transform.xy(cols, rows)
        lon, lat = self.crs.to_lonlat(x, y)
        ring = [[round(float(a), 7), round(float(b), 7)] for a, b in zip(lon, lat)]
        return ring + [ring[0]]

    def bounds_lonlat(self):
        ring = np.array(self.footprint_lonlat())
        return [float(ring[:, 0].min()), float(ring[:, 1].min()), float(ring[:, 0].max()), float(ring[:, 1].max())]


def _enum_int(v):
    try:
        return int(v)
    except Exception:
        try:
            return int(getattr(v, "value"))
        except Exception:
            return None


def _crs_from_geokeys(g: dict) -> CRS:
    model = _enum_int(g.get("GTModelTypeGeoKey"))
    proj = _enum_int(g.get("ProjectedCSTypeGeoKey"))
    geog = _enum_int(g.get("GeographicTypeGeoKey"))
    if model == 1 or (proj and proj != 32767):          # projected
        if proj and proj not in (0, 32767):
            return from_epsg(proj)
        p = _enum_int(g.get("ProjectionGeoKey"))         # user-defined projected CS with a UTM projection code
        if p and 16001 <= p <= 16060 and geog in (4326, None):
            return from_epsg(32600 + p - 16000)
        if p and 16101 <= p <= 16160 and geog in (4326, None):
            return from_epsg(32700 + p - 16100)
        cit = str(g.get("GTCitationGeoKey", "")) + " " + str(g.get("PCSCitationGeoKey", ""))
        from .crs import from_wkt
        return from_wkt(f'PROJCS["{cit}"]') if cit.strip() else from_epsg(proj or 0)
    if model == 2:
        return from_epsg(geog or 4326) if geog not in (None, 32767) else WGS84
    if model == 3:
        raise UnsupportedCRS("Geocentric coordinates are not supported.")
    if proj:
        return from_epsg(proj)
    if geog:
        return from_epsg(geog)
    raise UnsupportedCRS("The GeoTIFF does not say which coordinate system it uses.")


class Raster:
    """An open GeoTIFF. Use as a context manager."""

    def __init__(self, path: str):
        self.path = path
        try:
            self.tif = tifffile.TiffFile(path)
        except Exception as e:
            raise RasterError(f"This is not a readable TIFF file ({e.__class__.__name__}).")
        if not self.tif.pages:
            raise RasterError("The TIFF file contains no images.")
        self.page = self.tif.pages[0]
        self.info = self._inspect()

    def __enter__(self):
        return self

    def __exit__(self, *a):
        self.close()

    def close(self):
        try:
            self.tif.close()
        except Exception:
            pass

    # ---------------------------------------------------------------------------------------------------------------
    def _inspect(self) -> RasterInfo:
        p = self.page
        axes = p.axes
        if "Y" not in axes or "X" not in axes:
            raise RasterError("The TIFF has an unexpected layout.")
        if any(a not in "SYX" for a in axes.replace("Q", "")):
            raise RasterError(f"TIFF layout {axes} is not supported (only single images with bands).")
        bands = p.samplesperpixel if "S" in axes else 1
        comp = getattr(p.compression, "name", str(p.compression))
        info = RasterInfo(width=int(p.imagewidth), height=int(p.imagelength), bands=int(bands), dtype=str(np.dtype(p.dtype)),
                          georeferenced=False, photometric=getattr(p.photometric, "name", str(p.photometric)),
                          compression=comp, tiled=bool(p.is_tiled), overviews=max(0, len(self.tif.series[0].levels) - 1) if self.tif.series else 0)
        tags = p.tags
        nd = tags.get("GDAL_NODATA") or tags.get(42113)
        if nd is not None:
            try:
                info.nodata = float(str(nd.value).strip().strip("\x00"))
            except ValueError:
                info.nodata = None
        meta = tags.get("GDAL_METADATA") or tags.get(42112)
        if meta is not None:
            import re
            names = {}
            for m in re.finditer(r'<Item name="DESCRIPTION" sample="(\d+)"[^>]*>([^<]*)</Item>', str(meta.value)):
                names[int(m.group(1))] = html.unescape(m.group(2))
            info.band_names = [names.get(i, "") for i in range(info.bands)] if names else []
            txt = str(meta.value)
            for key, attr in (("SCALE", "scales"), ("OFFSET", "offsets")):
                vals = {int(m.group(1)): float(m.group(2)) for m in re.finditer(rf'<Item name="{key}" sample="(\d+)"[^>]*>([-0-9.eE+]+)</Item>', txt)}
                if vals:
                    setattr(info, attr, [vals.get(i) for i in range(info.bands)])
            c = re.search(r'<Item name="citation"[^>]*>([^<]*)</Item>', txt)
            if c:
                info.citation = html.unescape(c.group(1)).strip()
        try:
            cnt = p.databytecounts
            info.total_segments = len(cnt)
            info.stored_segments = int(sum(1 for x in cnt if x))
        except Exception:
            pass
        g = p.geotiff_tags if p.is_geotiff else None
        if not g:
            return info
        scale = g.get("ModelPixelScale"); tie = g.get("ModelTiepoint"); mtx = g.get("ModelTransformation")
        t = None
        if mtx is not None:
            m = np.asarray(mtx, dtype="float64").reshape(-1)
            if m.size >= 16:
                t = Affine(m[0], m[1], m[3], m[4], m[5], m[7])
        elif scale is not None and tie is not None:
            tp = np.asarray(tie, dtype="float64").reshape(-1)
            sx, sy = float(scale[0]), float(scale[1])
            i, j, x, y = tp[0], tp[1], tp[3], tp[4]
            t = Affine(sx, 0.0, x - i * sx, 0.0, -sy, y + j * sy)
        if t is None:
            return info
        if _enum_int(g.get("GTRasterTypeGeoKey")) == 2:      # PixelIsPoint: tie point is a pixel centre
            t = Affine(t.a, t.b, t.c - (t.a + t.b) / 2, t.d, t.e, t.f - (t.d + t.e) / 2)
        info.georeferenced = True
        info.transform = t
        try:
            info.crs = _crs_from_geokeys(g)
        except UnsupportedCRS as e:
            info.crs_error = str(e)
        return info

    # ---------------------------------------------------------------------------------------------------------------
    def _layout(self):
        p = self.page
        separate = int(p.planarconfig) == 2 and self.info.bands > 1
        planes = self.info.bands if separate else 1
        if p.is_tiled:
            th, tw = int(p.tilelength), int(p.tilewidth)
        else:
            th, tw = int(p.rowsperstrip or self.info.height), self.info.width
            th = min(th, self.info.height) or self.info.height
        down = math.ceil(self.info.height / th); across = math.ceil(self.info.width / tw)
        return separate, planes, th, tw, down, across

    def read(self, r0: int, r1: int, c0: int, c1: int, step: int = 1, bands: Optional[list] = None) -> np.ndarray:
        """Read rows r0..r1 and columns c0..c1 (end exclusive), every `step`-th pixel. Returns (bands, h, w)."""
        info = self.info
        r0, c0 = max(0, int(r0)), max(0, int(c0)); r1, c1 = min(info.height, int(r1)), min(info.width, int(c1))
        if r1 <= r0 or c1 <= c0:
            raise RasterError("The requested window is outside the raster.")
        bands = list(range(info.bands)) if bands is None else list(bands)
        rows = np.arange(r0, r1, step); cols = np.arange(c0, c1, step)
        out = np.empty((len(bands), len(rows), len(cols)), dtype=np.dtype(self.page.dtype))
        if info.nodata is not None and np.issubdtype(out.dtype, np.number):
            try:
                out[...] = info.nodata
            except (OverflowError, ValueError):
                out[...] = 0
        else:
            out[...] = 0
        separate, planes, th, tw, down, across = self._layout()
        fh = self.tif.filehandle
        offsets, counts = self.page.dataoffsets, self.page.databytecounts
        ty0, ty1 = r0 // th, (r1 - 1) // th; tx0, tx1 = c0 // tw, (c1 - 1) // tw
        plane_list = [b for b in bands] if separate else [0]
        for plane in plane_list:
            for ty in range(ty0, ty1 + 1):
                sy0 = ty * th
                rsel = np.nonzero((rows >= sy0) & (rows < sy0 + th))[0]
                if rsel.size == 0:
                    continue
                for tx in range(tx0, tx1 + 1):
                    sx0 = tx * tw
                    csel = np.nonzero((cols >= sx0) & (cols < sx0 + tw))[0]
                    if csel.size == 0:
                        continue
                    idx = plane * down * across + ty * across + tx
                    if idx >= len(offsets) or counts[idx] == 0:
                        continue
                    fh.seek(offsets[idx])
                    data = fh.read(counts[idx])
                    try:
                        seg, _, _ = self.page.decode(data, idx, jpegtables=self.page.jpegtables)
                    except (KeyError, ValueError) as e:
                        seg = self._fallback_decode(data, ty, th, tw)
                        if seg is None:
                            raise RasterError(f"This TIFF uses {info.compression} compression, which needs the 'imagecodecs' package. "
                                          "Install it (pip install imagecodecs) and try again.") from e
                    if seg is None:
                        continue
                    seg = np.asarray(seg)
                    if seg.ndim == 4:
                        seg = seg[0]                          # (h, w, samples)
                    sub = seg[np.ix_(rows[rsel] - sy0, cols[csel] - sx0)]
                    if separate:
                        out[bands.index(plane)][np.ix_(rsel, csel)] = sub[..., 0]
                    else:
                        for k, b in enumerate(bands):
                            out[k][np.ix_(rsel, csel)] = sub[..., b] if sub.ndim == 3 else sub
        return out

    def _fallback_decode(self, data: bytes, ty: int, th: int, tw: int):
        """Decode LZW without imagecodecs (pure Python). Returns (h, w, samples) or None if unsupported."""
        p = self.page
        if int(p.compression) != 5:
            return None
        from . import lzw
        samples = 1 if (int(p.planarconfig) == 2) else int(p.samplesperpixel)
        rows = th if p.is_tiled else min(th, self.info.height - ty * th)
        try:
            return lzw.decode_segment(data, (rows, tw, samples), p.dtype, int(p.predictor or 1),
                                      "<" if self.tif.byteorder == "<" else ">")
        except Exception:
            return None

    def read_overview(self, max_dim: int = 2048, bands: Optional[list] = None):
        """Decimated copy of the whole raster for previews. Returns (array, step)."""
        step = max(1, math.ceil(max(self.info.width, self.info.height) / max_dim))
        return self.read(0, self.info.height, 0, self.info.width, step=step, bands=bands), step


def inspect(path: str) -> dict:
    """Metadata a person can check: never assumes a TIFF is satellite imagery."""
    with Raster(path) as r:
        i = r.info
        meta = {"width": i.width, "height": i.height, "bands": i.bands, "dtype": i.dtype, "nodata": i.nodata,
                "photometric": i.photometric, "compression": i.compression, "tiled": i.tiled, "overviews": i.overviews,
                "georeferenced": i.georeferenced, "band_names": i.band_names}
        if i.scales and any(v not in (None, 1.0) for v in i.scales):
            meta["scales"] = i.scales
        if i.offsets and any(v not in (None, 0.0) for v in i.offsets):
            meta["offsets"] = i.offsets
        if i.citation:
            meta["citation"] = i.citation
        if i.total_segments > 0:
            meta["stored_fraction"] = round(i.stored_segments / i.total_segments, 4)
            meta["empty"] = i.stored_segments == 0
        if i.georeferenced and i.transform is not None:
            res = i.resolution()
            meta.update({"transform": i.transform.to_list(), "rotated": i.transform.rotated, "resolution": [res[0], res[1]]})
        if i.crs is not None:
            meta["crs"] = i.crs.to_dict()
            meta["bounds_native"] = i.bounds_native()
            meta["bounds"] = i.bounds_lonlat()
            meta["footprint"] = {"type": "Polygon", "coordinates": [i.footprint_lonlat()]}
            if i.crs.kind == "geographic":
                lat = (meta["bounds"][1] + meta["bounds"][3]) / 2
                meta["resolution_m"] = [res[0] * 111320 * math.cos(math.radians(lat)), res[1] * 110540]
            else:
                meta["resolution_m"] = [res[0], res[1]]
        elif i.crs_error:
            meta["crs_error"] = i.crs_error
        meta["raster_kind"], meta["raster_kind_label"] = classify(i)
        return meta


def classify(i: RasterInfo):
    """Describe what the raster looks like from its structure — not what it is claimed to be."""
    if i.total_segments > 0 and i.stored_segments == 0:
        return "empty", "Raster with no pixel data stored (the file has a grid but every data block is empty)"
    if not i.georeferenced:
        return "image", "Image without georeferencing (cannot be placed on the map)"
    dt = np.dtype(i.dtype)
    if i.bands in (3, 4) and dt == np.uint8 and i.photometric.upper() in ("RGB", "YCBCR", "MINISBLACK", "SEPARATED"):
        return "rgb", "RGB image (e.g. drone or aerial orthophoto)" + (" with alpha band" if i.bands == 4 else "")
    if i.bands >= 4:
        return "multiband", f"Multiband raster ({i.bands} bands, {i.dtype}) — possibly multispectral imagery"
    if i.bands == 3:
        return "multiband", f"3-band raster ({i.dtype})"
    if i.bands == 2:
        return "multiband", f"2-band raster ({i.dtype})"
    if np.issubdtype(dt, np.floating):
        return "single", f"Single-band continuous raster ({i.dtype}) — e.g. elevation, index or model output"
    return "single", f"Single-band raster ({i.dtype}) — e.g. classification, mask or a single image band"


# ------------------------------------------------------------------------------------------------------------------
def valid_mask(arr: np.ndarray, nodata) -> np.ndarray:
    """True where every band has data (bands, h, w) → (h, w)."""
    m = np.ones(arr.shape[1:], dtype=bool)
    if nodata is not None:
        if math.isnan(float(nodata)):
            if np.issubdtype(arr.dtype, np.floating):
                m &= ~np.isnan(arr).any(axis=0)
        else:
            m &= ~(arr == nodata).any(axis=0)
    if np.issubdtype(arr.dtype, np.floating):
        m &= np.isfinite(arr).all(axis=0)
    return m


def rasterize(rings: list, height: int, width: int) -> np.ndarray:
    """Even-odd fill of polygon rings given in pixel coordinates (col, row). Pixel centres are tested."""
    mask = np.zeros((height, width), dtype=bool)
    edges = []
    for ring in rings:
        r = np.asarray(ring, dtype="float64")
        if len(r) < 3:
            continue
        a = r; b = np.roll(r, -1, axis=0)
        edges.append(np.concatenate([a, b], axis=1))
    if not edges:
        return mask
    e = np.concatenate(edges)
    x0, y0, x1, y1 = e[:, 0], e[:, 1], e[:, 2], e[:, 3]
    ymin = np.minimum(y0, y1); ymax = np.maximum(y0, y1)
    for row in range(height):
        yc = row + 0.5
        sel = (ymin <= yc) & (ymax > yc) & (y0 != y1)
        if not sel.any():
            continue
        xs = x0[sel] + (yc - y0[sel]) * (x1[sel] - x0[sel]) / (y1[sel] - y0[sel])
        xs.sort()
        for k in range(0, len(xs) - 1, 2):
            a = int(math.ceil(xs[k] - 0.5)); b = int(math.floor(xs[k + 1] - 0.5))
            if b >= a:
                mask[row, max(0, a):min(width, b + 1)] = True
    return mask


def densify(ring, max_seg_deg: float = 0.01):
    out = []
    for (x0, y0), (x1, y1) in zip(ring[:-1], ring[1:]):
        n = max(1, int(math.ceil(max(abs(x1 - x0), abs(y1 - y0)) / max_seg_deg)))
        for k in range(n):
            out.append((x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n))
    out.append(tuple(ring[-1]))
    return out


def polygons_of(geom: dict) -> list:
    """List of polygons (each a list of rings) from Polygon / MultiPolygon GeoJSON."""
    if geom["type"] == "Polygon":
        return [geom["coordinates"]]
    if geom["type"] == "MultiPolygon":
        return list(geom["coordinates"])
    raise RasterError("The area of interest must be a polygon.")


# ------------------------------------------------------------------------------------------------------------------
def geokeys_for(crs: CRS) -> tuple:
    keys = [1, 1, 0, 0]
    entries = [(1024, 0, 1, 2 if crs.kind == "geographic" else 1), (1025, 0, 1, 1)]
    entries.append((2048, 0, 1, 4326) if crs.kind == "geographic" else (3072, 0, 1, crs.epsg))
    for e in entries:
        keys.extend(e)
    keys[3] = len(entries)
    return tuple(keys)


def _xml_ascii(text) -> str:
    """TIFF ASCII tags must be 7-bit: escape XML specials and write other characters (e.g. "−", "é") as &#NNNN; references,
    which GDAL and this reader decode back to the original text."""
    return html.escape(str(text), quote=True).encode("ascii", "xmlcharrefreplace").decode("ascii")


def write_geotiff(path: str, arr: np.ndarray, t: Affine, crs: CRS, nodata=None, band_names: Optional[list] = None,
                  scales: Optional[list] = None, offsets: Optional[list] = None, citation: str = ""):
    """Tiled, DEFLATE-compressed GeoTIFF readable by GDAL, QGIS and ArcGIS. arr is (bands, h, w)."""
    if t.rotated:
        raise RasterError("Rotated rasters cannot be written yet.")
    extratags = [
        (33550, "d", 3, (t.a, -t.e, 0.0), False),
        (33922, "d", 6, (0.0, 0.0, 0.0, t.c, t.f, 0.0), False),
        (34735, "H", len(geokeys_for(crs)), geokeys_for(crs), False),
    ]
    if nodata is not None:
        extratags.append((42113, "s", 0, ("nan" if isinstance(nodata, float) and math.isnan(nodata) else repr(nodata if not float(nodata).is_integer() else int(nodata))), False))
    items = ""
    if band_names:
        items += "".join(f'<Item name="DESCRIPTION" sample="{i}" role="description">{_xml_ascii(n)}</Item>' for i, n in enumerate(band_names) if n)
    for key, vals in (("SCALE", scales), ("OFFSET", offsets)):
        for i, v in enumerate(vals or []):
            if v is not None:
                items += f'<Item name="{key}" sample="{i}" role="{key.lower()}">{v!r}</Item>'
    if citation:
        items += f'<Item name="citation" sample="0">{_xml_ascii(citation)}</Item>'
    if True:
        if items:
            extratags.append((42112, "s", 0, f"<GDALMetadata>{items}</GDALMetadata>", False))
    bands, h, w = arr.shape
    tile = (256, 256) if (h >= 256 and w >= 256) else None
    tifffile.imwrite(path, arr if bands > 1 else arr[0], photometric="minisblack", planarconfig="separate" if bands > 1 else None,
                     compression="zlib", compressionargs={"level": 6}, tile=tile, extratags=extratags, metadata=None)


# ------------------------------------------------------------------------------------------------------------------
def resample_to_grid(src_arr: np.ndarray, src_t: Affine, src_crs: CRS, dst_t: Affine, dst_crs: CRS, dst_h: int, dst_w: int,
                     nodata, method: str = "nearest", chunk_rows: int = 512) -> np.ndarray:
    """Reproject/resample src (bands, h, w) onto a destination grid. Pixels with no source become nodata."""
    bands = src_arr.shape[0]
    is_float = np.issubdtype(src_arr.dtype, np.floating)
    fill = nodata if nodata is not None else (np.nan if is_float else 0)
    out = np.empty((bands, dst_h, dst_w), dtype=src_arr.dtype)
    out[...] = fill
    sh, sw = src_arr.shape[1:]
    src_valid = valid_mask(src_arr, nodata)
    cols = np.arange(dst_w) + 0.5
    for r0 in range(0, dst_h, chunk_rows):
        r1 = min(dst_h, r0 + chunk_rows)
        rr, cc = np.meshgrid(np.arange(r0, r1) + 0.5, cols, indexing="ij")
        x, y = dst_t.xy(cc, rr)
        sx, sy = transform(dst_crs, src_crs, x, y)
        fc, fr = src_t.colrow(sx, sy)
        if method == "bilinear":
            c0 = np.floor(fc - 0.5).astype(np.int64); r0i = np.floor(fr - 0.5).astype(np.int64)
            dx = fc - 0.5 - c0; dy = fr - 0.5 - r0i
            ok = (c0 >= 0) & (r0i >= 0) & (c0 + 1 < sw) & (r0i + 1 < sh)
            c0c = np.clip(c0, 0, sw - 2) if sw > 1 else np.zeros_like(c0); r0c = np.clip(r0i, 0, sh - 2) if sh > 1 else np.zeros_like(r0i)
            v = src_valid
            ok &= v[r0c, c0c] & v[r0c, c0c + 1] & v[r0c + 1, c0c] & v[r0c + 1, c0c + 1] if sw > 1 and sh > 1 else ok
            for b in range(bands):
                s = src_arr[b].astype("float64")
                val = (s[r0c, c0c] * (1 - dx) * (1 - dy) + s[r0c, c0c + 1] * dx * (1 - dy) + s[r0c + 1, c0c] * (1 - dx) * dy + s[r0c + 1, c0c + 1] * dx * dy)
                if not is_float:
                    info = np.iinfo(src_arr.dtype); val = np.clip(np.rint(val), info.min, info.max)
                blk = out[b, r0:r1]
                blk[ok] = val[ok].astype(src_arr.dtype)
        else:
            ci = np.floor(fc).astype(np.int64); ri = np.floor(fr).astype(np.int64)
            ok = (ci >= 0) & (ri >= 0) & (ci < sw) & (ri < sh)
            cic = np.clip(ci, 0, sw - 1); ric = np.clip(ri, 0, sh - 1)
            ok &= src_valid[ric, cic]
            for b in range(bands):
                blk = out[b, r0:r1]
                blk[ok] = src_arr[b][ric[ok], cic[ok]]
    return out


def band_stats(arr: np.ndarray, valid: np.ndarray, bins: int = 32) -> list:
    out = []
    for b in range(arr.shape[0]):
        v = arr[b][valid].astype("float64")
        if v.size == 0:
            out.append({"band": b + 1, "count": 0}); continue
        p2, p50, p98 = np.percentile(v, [2, 50, 98])
        lo, hi = float(v.min()), float(v.max())
        hist, edges = np.histogram(v, bins=bins, range=(lo, hi if hi > lo else lo + 1))
        out.append({"band": b + 1, "count": int(v.size), "min": lo, "max": hi, "mean": float(v.mean()), "std": float(v.std()),
                    "p2": float(p2), "median": float(p50), "p98": float(p98), "histogram": hist.tolist(), "hist_range": [float(edges[0]), float(edges[-1])]})
    return out
