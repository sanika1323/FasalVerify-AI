"""Map previews: a raster reprojected to Web Mercator as a PNG, plus the lon/lat corners MapLibre needs to place it.

Because the PNG is warped to Web Mercator and its corners are the Web Mercator bounding box, MapLibre's image source
draws every pixel at its true position.
"""
from __future__ import annotations

import io
import math
from typing import Optional

import numpy as np

from .crs import WEB_MERCATOR, transform
from .raster import Affine, Raster, RasterError, valid_mask

# Brown → yellow → green, for normalised-difference indices (-1..1).
_INDEX_STOPS = [(-1.0, (120, 72, 40)), (0.0, (214, 196, 140)), (0.2, (236, 222, 120)), (0.4, (166, 206, 90)), (0.6, (76, 160, 70)), (1.0, (16, 92, 44))]
_SEQ_STOPS = [(0.0, (68, 1, 84)), (0.25, (59, 82, 139)), (0.5, (33, 145, 140)), (0.75, (94, 201, 98)), (1.0, (253, 231, 37))]


def _ramp(v: np.ndarray, stops) -> np.ndarray:
    xs = np.array([s[0] for s in stops]); cs = np.array([s[1] for s in stops], dtype="float64")
    out = np.empty(v.shape + (3,), dtype=np.uint8)
    for k in range(3):
        out[..., k] = np.interp(v, xs, cs[:, k]).astype(np.uint8)
    return out


def _stretch(b: np.ndarray, valid: np.ndarray, lo=None, hi=None):
    v = b[valid].astype("float64")
    if v.size == 0:
        return np.zeros(b.shape, dtype=np.uint8), (0.0, 1.0)
    if lo is None or hi is None:
        lo, hi = np.percentile(v, [2, 98])
    if hi <= lo:
        hi = lo + 1
    return (np.clip((b.astype("float64") - lo) / (hi - lo), 0, 1) * 255).astype(np.uint8), (float(lo), float(hi))


def colourise(arr: np.ndarray, nodata, mode: str, display_bands: Optional[list] = None):
    """(bands, h, w) → RGBA uint8 (h, w, 4) and a description of the rendering."""
    valid = valid_mask(arr, nodata)
    h, w = arr.shape[1:]
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    info = {"mode": mode}
    if mode == "index":
        v = np.where(valid, arr[0].astype("float64"), 0)
        rgba[..., :3] = _ramp(np.clip(v, -1, 1), _INDEX_STOPS)
        info["legend"] = {"type": "index", "min": -1, "max": 1, "stops": [[s[0], "#%02x%02x%02x" % s[1]] for s in _INDEX_STOPS]}
    elif mode == "rgb":
        bands = display_bands or [0, 1, 2]
        info["bands"] = [b + 1 for b in bands]
        if arr.dtype == np.uint8:
            for k, b in enumerate(bands):
                rgba[..., k] = arr[b]
            info["stretch"] = "none"
        else:
            ranges = []
            for k, b in enumerate(bands):
                rgba[..., k], r = _stretch(arr[b], valid)
                ranges.append(r)
            info["stretch"] = "2–98 % per band"; info["ranges"] = ranges
    else:                                                     # single band
        b = (display_bands or [0])[0]
        info["bands"] = [b + 1]
        g, r = _stretch(arr[b], valid)
        if np.issubdtype(arr.dtype, np.floating):
            rgba[..., :3] = _ramp(g.astype("float64") / 255.0, _SEQ_STOPS)
            info["legend"] = {"type": "continuous", "min": r[0], "max": r[1], "stops": [[s[0], "#%02x%02x%02x" % s[1]] for s in _SEQ_STOPS]}
        else:
            rgba[..., 0] = rgba[..., 1] = rgba[..., 2] = g
            info["legend"] = {"type": "grey", "min": r[0], "max": r[1]}
        info["stretch"] = "2–98 %"
    rgba[..., 3] = np.where(valid, 255, 0)
    return rgba, info


def default_mode(bands: int, dtype: str, kind: str = "") -> tuple:
    if kind == "index":
        return "index", [0]
    if bands >= 3:
        return "rgb", [0, 1, 2]
    return "single", [0]


def render(path: str, out_png: str, mode: Optional[str] = None, display_bands: Optional[list] = None, kind: str = "", max_dim: int = 1600) -> dict:
    """Warp a GeoTIFF to Web Mercator and save a PNG. Returns corners and rendering info."""
    from PIL import Image
    with Raster(path) as r:
        i = r.info
        if not i.usable:
            raise RasterError(i.crs_error or "The raster is not georeferenced, so it cannot be placed on the map.")
        m, b = default_mode(i.bands, i.dtype, kind)
        names = [str(n).upper() for n in (i.band_names or [])]
        if not display_bands and all(x in names for x in ("B04", "B03", "B02")):   # band names say true colour is available
            m, b = "rgb", [names.index("B04"), names.index("B03"), names.index("B02")]
        mode = mode or m; display_bands = display_bands or b
        ov, step = r.read_overview(max_dim=max_dim * 2, bands=sorted(set(display_bands)))
        remap = {bb: k for k, bb in enumerate(sorted(set(display_bands)))}
        ov_t = Affine(i.transform.a * step, i.transform.b * step, i.transform.c, i.transform.d * step, i.transform.e * step, i.transform.f)
        rgba_src, info = colourise(ov, i.nodata, mode, [remap[x] for x in display_bands])
        info["bands"] = [x + 1 for x in display_bands]
        # Destination grid in Web Mercator covering the footprint.
        ring = np.array(i.footprint_lonlat(48))
        lat = np.clip(ring[:, 1], -85.0, 85.0)
        mx, my = WEB_MERCATOR.from_lonlat(ring[:, 0], lat)
        x0, x1, y0, y1 = float(mx.min()), float(mx.max()), float(my.min()), float(my.max())
        span = max(x1 - x0, y1 - y0)
        scale = span / max_dim
        W = max(1, int(math.ceil((x1 - x0) / scale))); H = max(1, int(math.ceil((y1 - y0) / scale)))
        dst_t = Affine(scale, 0.0, x0, 0.0, -scale, y1)
        out = np.zeros((H, W, 4), dtype=np.uint8)
        cols = np.arange(W) + 0.5
        sh, sw = rgba_src.shape[:2]
        for r0 in range(0, H, 256):
            r1 = min(H, r0 + 256)
            rr, cc = np.meshgrid(np.arange(r0, r1) + 0.5, cols, indexing="ij")
            x, y = dst_t.xy(cc, rr)
            sx, sy = transform(WEB_MERCATOR, i.crs, x, y)
            fc, fr = ov_t.colrow(sx, sy)
            ci = np.floor(fc).astype(np.int64); ri = np.floor(fr).astype(np.int64)
            ok = (ci >= 0) & (ri >= 0) & (ci < sw) & (ri < sh)
            blk = out[r0:r1]
            blk[ok] = rgba_src[ri[ok], ci[ok]]
        Image.fromarray(out, "RGBA").save(out_png, optimize=False, compress_level=6)
        lon0, lat1 = WEB_MERCATOR.to_lonlat(x0, y1); lon1, lat0 = WEB_MERCATOR.to_lonlat(x1, y0)
        corners = [[float(lon0), float(lat1)], [float(lon1), float(lat1)], [float(lon1), float(lat0)], [float(lon0), float(lat0)]]
        return {"corners": corners, "width": W, "height": H, **info}


def png_bytes(rgba: np.ndarray) -> bytes:
    from PIL import Image
    buf = io.BytesIO(); Image.fromarray(rgba, "RGBA").save(buf, format="PNG"); return buf.getvalue()
