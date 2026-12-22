"""Vector readers (GeoJSON, GeoPackage, zipped Shapefile) without GDAL, plus geodesic area.

Everything is converted to WGS 84 GeoJSON for the map; the source CRS is reported so people can check it.
"""
from __future__ import annotations

import io
import json
import math
import sqlite3
import struct
import zipfile
from typing import Optional

import numpy as np

from .crs import CRS, UnsupportedCRS, WGS84, from_epsg, from_geojson_crs, from_wkt


class VectorError(ValueError):
    pass


MAX_FEATURES = 200_000


# ---------------------------------------------------------------------------------------------------------- geometry
def _map_coords(c, fn):
    if isinstance(c, (list, tuple)) and c and isinstance(c[0], (int, float)):
        return fn(c)
    return [_map_coords(x, fn) for x in c]


def reproject_geometry(g: dict, src: CRS) -> dict:
    if g is None or src == WGS84:
        return g
    if g["type"] == "GeometryCollection":
        return {"type": "GeometryCollection", "geometries": [reproject_geometry(x, src) for x in g["geometries"]]}

    def fn(p):
        lon, lat = src.to_lonlat(p[0], p[1])
        return [round(float(lon), 8), round(float(lat), 8)]
    return {"type": g["type"], "coordinates": _map_coords(g["coordinates"], fn)}


def _walk(c, acc):
    if isinstance(c, (list, tuple)) and c and isinstance(c[0], (int, float)):
        acc.append((c[0], c[1])); return
    for x in c:
        _walk(x, acc)


def bbox(features: list) -> Optional[list]:
    pts = []
    for f in features:
        g = f.get("geometry")
        if not g:
            continue
        if g["type"] == "GeometryCollection":
            for x in g["geometries"]:
                _walk(x["coordinates"], pts)
        else:
            _walk(g["coordinates"], pts)
    if not pts:
        return None
    a = np.array(pts, dtype="float64")
    return [float(a[:, 0].min()), float(a[:, 1].min()), float(a[:, 0].max()), float(a[:, 1].max())]


R_EARTH = 6371008.8


def ring_area_m2(ring) -> float:
    """Area of a lon/lat ring on the authalic sphere (spherical excess). Accurate to about 0.3 %."""
    if len(ring) < 4:
        return 0.0
    a = np.radians(np.asarray(ring, dtype="float64"))
    lon, lat = a[:, 0], a[:, 1]
    # Chamberlain & Duquette (2007)
    lon1, lat1 = lon[:-1], lat[:-1]; lon2, lat2 = lon[1:], lat[1:]
    dl = (lon2 - lon1 + math.pi) % (2 * math.pi) - math.pi
    s = np.sum(dl * (2 + np.sin(lat1) + np.sin(lat2)))
    return abs(float(s) * R_EARTH * R_EARTH / 2.0)


def area_m2(geom: dict) -> float:
    t = geom["type"]
    polys = [geom["coordinates"]] if t == "Polygon" else geom["coordinates"] if t == "MultiPolygon" else []
    total = 0.0
    for p in polys:
        if not p:
            continue
        total += ring_area_m2(p[0]) - sum(ring_area_m2(h) for h in p[1:])
    return total


def perimeter_m(geom: dict) -> float:
    t = geom["type"]
    polys = [geom["coordinates"]] if t == "Polygon" else geom["coordinates"] if t == "MultiPolygon" else []
    total = 0.0
    for p in polys:
        for ring in p[:1]:
            a = np.radians(np.asarray(ring, dtype="float64"))
            lat1, lat2 = a[:-1, 1], a[1:, 1]; dl = a[1:, 0] - a[:-1, 0]
            h = np.sin((lat2 - lat1) / 2) ** 2 + np.cos(lat1) * np.cos(lat2) * np.sin(dl / 2) ** 2
            total += float(np.sum(2 * R_EARTH * np.arcsin(np.sqrt(np.clip(h, 0, 1)))))
    return total


def validate_polygon(geom: dict) -> dict:
    """Normalise a Polygon/MultiPolygon in lon/lat: closes rings, checks ranges and size. Returns the geometry."""
    if not isinstance(geom, dict) or geom.get("type") not in ("Polygon", "MultiPolygon"):
        raise VectorError("The area of interest must be a polygon or multipolygon.")
    polys = [geom.get("coordinates")] if geom["type"] == "Polygon" else geom.get("coordinates")
    if not isinstance(polys, list) or not polys:
        raise VectorError("The polygon has no coordinates.")
    out = []
    n_pts = 0
    for p in polys:
        rings = []
        for ring in p:
            pts = [[float(x[0]), float(x[1])] for x in ring]
            if len(pts) >= 2 and pts[0] != pts[-1]:
                pts.append(list(pts[0]))
            if len(pts) < 4:
                raise VectorError("Each polygon ring needs at least three distinct points.")
            for lon, lat in pts:
                if not (-180 <= lon <= 180 and -85 <= lat <= 85) or not (math.isfinite(lon) and math.isfinite(lat)):
                    raise VectorError("Coordinates must be longitude/latitude in degrees.")
            n_pts += len(pts)
            rings.append(pts)
        out.append(rings)
    if n_pts > 50_000:
        raise VectorError("The polygon has too many vertices (more than 50,000). Simplify it first.")
    g = {"type": "Polygon", "coordinates": out[0]} if len(out) == 1 else {"type": "MultiPolygon", "coordinates": out}
    if area_m2(g) <= 1.0:
        raise VectorError("The polygon has no area.")
    return g


def union_polygons(features: list) -> dict:
    """Collect every polygon in a feature list into one MultiPolygon (no dissolve)."""
    polys = []
    for f in features:
        g = f.get("geometry") or {}
        if g.get("type") == "Polygon":
            polys.append(g["coordinates"])
        elif g.get("type") == "MultiPolygon":
            polys.extend(g["coordinates"])
    if not polys:
        raise VectorError("The file has no polygons to use as an area of interest.")
    return {"type": "Polygon", "coordinates": polys[0]} if len(polys) == 1 else {"type": "MultiPolygon", "coordinates": polys}


# ---------------------------------------------------------------------------------------------------------- readers
def read_geojson(data: bytes):
    try:
        obj = json.loads(data.decode("utf-8-sig"))
    except Exception:
        raise VectorError("The file is not valid GeoJSON.")
    t = obj.get("type") if isinstance(obj, dict) else None
    if t == "FeatureCollection":
        feats = obj.get("features") or []
    elif t == "Feature":
        feats = [obj]
    elif t in ("Point", "MultiPoint", "LineString", "MultiLineString", "Polygon", "MultiPolygon", "GeometryCollection"):
        feats = [{"type": "Feature", "properties": {}, "geometry": obj}]
    else:
        raise VectorError("The file is not valid GeoJSON (no features or geometry).")
    try:
        crs = from_geojson_crs(obj.get("crs"))
    except UnsupportedCRS as e:
        raise VectorError(str(e))
    return feats, crs


def _wkb(buf: bytes, off: int = 0):
    """Parse WKB/EWKB. Returns (geometry dict, new offset). Z/M values are dropped."""
    bo = buf[off]; e = "<" if bo == 1 else ">"
    (t,) = struct.unpack_from(e + "I", buf, off + 1); off += 5
    has_z = has_m = False
    if t & 0x80000000: has_z = True
    if t & 0x40000000: has_m = True
    if t & 0x20000000: off += 4                                   # EWKB SRID
    t &= 0x0FFFFFFF
    if t >= 3000: has_z = has_m = True; t -= 3000
    elif t >= 2000: has_m = True; t -= 2000
    elif t >= 1000: has_z = True; t -= 1000
    dims = 2 + int(has_z) + int(has_m)

    def pts(n, o):
        a = struct.unpack_from(e + "d" * (n * dims), buf, o)
        return [[a[i * dims], a[i * dims + 1]] for i in range(n)], o + 8 * n * dims

    if t == 1:
        p, off = pts(1, off); return {"type": "Point", "coordinates": p[0]}, off
    if t == 2:
        (n,) = struct.unpack_from(e + "I", buf, off); p, off = pts(n, off + 4); return {"type": "LineString", "coordinates": p}, off
    if t == 3:
        (nr,) = struct.unpack_from(e + "I", buf, off); off += 4; rings = []
        for _ in range(nr):
            (n,) = struct.unpack_from(e + "I", buf, off); p, off = pts(n, off + 4); rings.append(p)
        return {"type": "Polygon", "coordinates": rings}, off
    if t in (4, 5, 6, 7):
        (n,) = struct.unpack_from(e + "I", buf, off); off += 4; parts = []
        for _ in range(n):
            g, off = _wkb(buf, off); parts.append(g)
        if t == 7:
            return {"type": "GeometryCollection", "geometries": parts}, off
        name = {4: "MultiPoint", 5: "MultiLineString", 6: "MultiPolygon"}[t]
        return {"type": name, "coordinates": [g["coordinates"] for g in parts]}, off
    raise VectorError(f"Unsupported geometry type code {t}.")


def read_gpkg(path: str):
    try:
        con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
        con.row_factory = sqlite3.Row
        layers = con.execute("SELECT c.table_name, g.column_name, g.srs_id FROM gpkg_contents c JOIN gpkg_geometry_columns g ON g.table_name = c.table_name WHERE c.data_type = 'features'").fetchall()
    except sqlite3.DatabaseError:
        raise VectorError("The file is not a valid GeoPackage.")
    if not layers:
        raise VectorError("The GeoPackage has no feature layers.")
    table, col, srs_id = layers[0]["table_name"], layers[0]["column_name"], layers[0]["srs_id"]
    srs = con.execute("SELECT organization, organization_coordsys_id, definition FROM gpkg_spatial_ref_sys WHERE srs_id = ?", (srs_id,)).fetchone()
    try:
        if srs and str(srs["organization"]).upper() == "EPSG" and srs["organization_coordsys_id"] > 0:
            crs = from_epsg(int(srs["organization_coordsys_id"]))
        else:
            crs = from_wkt(srs["definition"] if srs else "")
    except UnsupportedCRS as e:
        raise VectorError(str(e))
    feats = []
    q = f'SELECT * FROM "{table.replace(chr(34), "")}"'
    for row in con.execute(q):
        if len(feats) >= MAX_FEATURES:
            break
        blob = row[col]
        geom = None
        if blob:
            b = bytes(blob)
            if b[:2] != b"GP":
                raise VectorError("Unexpected geometry encoding in the GeoPackage.")
            flags = b[3]
            env = (flags >> 1) & 0x07
            hdr = 8 + {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}.get(env, 0)
            if not (flags >> 4) & 1:                              # not an empty geometry
                geom, _ = _wkb(b, hdr)
        props = {k: row[k] for k in row.keys() if k != col and not isinstance(row[k], (bytes, memoryview))}
        feats.append({"type": "Feature", "properties": props, "geometry": geom})
    con.close()
    extra = f" (first of {len(layers)} layers: {table})" if len(layers) > 1 else ""
    return feats, crs, extra


def _dbf(data: bytes):
    if len(data) < 32:
        return []
    n = struct.unpack_from("<I", data, 4)[0]; hlen, rlen = struct.unpack_from("<HH", data, 8)
    fields = []
    off = 32
    while off < hlen - 1 and data[off] != 0x0D:
        name = data[off:off + 11].split(b"\x00")[0].decode("latin-1")
        ftype = chr(data[off + 11]); flen = data[off + 16]
        fields.append((name, ftype, flen)); off += 32
    recs = []
    for i in range(min(n, MAX_FEATURES)):
        o = hlen + i * rlen
        if o + rlen > len(data):
            break
        if data[o] == 0x2A:                                       # deleted
            recs.append(None); continue
        o += 1; rec = {}
        for name, ftype, flen in fields:
            raw = data[o:o + flen]; o += flen
            try:
                txt = raw.decode("utf-8").strip()
            except UnicodeDecodeError:
                txt = raw.decode("latin-1").strip()
            if ftype in ("N", "F"):
                try:
                    rec[name] = float(txt) if any(c in txt for c in ".eE") else int(txt)
                except ValueError:
                    rec[name] = None
            elif ftype == "L":
                rec[name] = txt.upper() in ("Y", "T") if txt else None
            else:
                rec[name] = txt
        recs.append(rec)
    return recs


def _is_clockwise(ring) -> bool:
    a = 0.0
    for (x0, y0), (x1, y1) in zip(ring[:-1], ring[1:]):
        a += (x1 - x0) * (y1 + y0)
    return a > 0


def _shp(data: bytes):
    if len(data) < 100 or struct.unpack_from(">I", data, 0)[0] != 9994:
        raise VectorError("The .shp file is not a valid shapefile.")
    off = 100; out = []
    while off + 8 <= len(data) and len(out) < MAX_FEATURES:
        _, clen = struct.unpack_from(">II", data, off); off += 8
        rec = data[off:off + clen * 2]; off += clen * 2
        if len(rec) < 4:
            break
        st = struct.unpack_from("<I", rec, 0)[0]
        base = st % 10 if st < 30 else st
        if st == 0:
            out.append(None); continue
        if st in (1, 11, 21):
            x, y = struct.unpack_from("<2d", rec, 4); out.append({"type": "Point", "coordinates": [x, y]}); continue
        if st in (8, 18, 28):
            n = struct.unpack_from("<I", rec, 36)[0]; a = struct.unpack_from(f"<{2 * n}d", rec, 40)
            out.append({"type": "MultiPoint", "coordinates": [[a[2 * i], a[2 * i + 1]] for i in range(n)]}); continue
        if st in (3, 13, 23, 5, 15, 25):
            nparts, npts = struct.unpack_from("<2I", rec, 36)
            parts = list(struct.unpack_from(f"<{nparts}I", rec, 44)) + [npts]
            a = struct.unpack_from(f"<{2 * npts}d", rec, 44 + 4 * nparts)
            rings = [[[a[2 * k], a[2 * k + 1]] for k in range(parts[i], parts[i + 1])] for i in range(nparts)]
            if st in (3, 13, 23):
                out.append({"type": "LineString", "coordinates": rings[0]} if len(rings) == 1 else {"type": "MultiLineString", "coordinates": rings})
            else:
                polys = []
                for r in rings:
                    if _is_clockwise(r) or not polys:
                        polys.append([r])                         # outer rings are clockwise in shapefiles
                    else:
                        polys[-1].append(r)
                out.append({"type": "Polygon", "coordinates": polys[0]} if len(polys) == 1 else {"type": "MultiPolygon", "coordinates": polys})
            continue
        raise VectorError(f"Shapefile geometry type {base} is not supported.")
    return out


def read_shapefile_zip(path: str):
    try:
        z = zipfile.ZipFile(path)
    except zipfile.BadZipFile:
        raise VectorError("The file is not a valid ZIP archive.")
    names = [n for n in z.namelist() if not n.endswith("/") and "__MACOSX" not in n]
    shps = [n for n in names if n.lower().endswith(".shp")]
    if not shps:
        raise VectorError("The ZIP does not contain a .shp file.")
    stem = shps[0][:-4]
    def part(ext):
        for n in names:
            if n.lower() == (stem + ext).lower():
                return z.read(n)
        return None
    shp = part(".shp"); dbf = part(".dbf") or b""; prj = part(".prj")
    if prj is None:
        raise VectorError("The shapefile has no .prj file, so its coordinate system is unknown. Include the .prj in the ZIP.")
    try:
        crs = from_wkt(prj.decode("latin-1"))
    except UnsupportedCRS as e:
        raise VectorError(str(e))
    geoms = _shp(shp); recs = _dbf(dbf)
    feats = []
    for i, g in enumerate(geoms):
        props = recs[i] if i < len(recs) and recs[i] is not None else {}
        feats.append({"type": "Feature", "properties": props, "geometry": g})
    extra = f" ({len(shps)} shapefiles in the ZIP; using {shps[0].split('/')[-1]})" if len(shps) > 1 else ""
    return feats, crs, extra


def load(path: str, ext: str):
    """Return (features in WGS 84, source CRS, note)."""
    note = ""
    if ext in (".geojson", ".json"):
        with open(path, "rb") as f:
            feats, crs = read_geojson(f.read())
    elif ext == ".gpkg":
        feats, crs, note = read_gpkg(path)
    elif ext == ".zip":
        feats, crs, note = read_shapefile_zip(path)
    else:
        raise VectorError("Unsupported vector format.")
    feats = feats[:MAX_FEATURES]
    out = []
    for f in feats:
        g = f.get("geometry")
        props = f.get("properties") or {}
        props = {k: (v if isinstance(v, (str, int, float, bool)) or v is None else str(v)) for k, v in list(props.items())[:60]}
        out.append({"type": "Feature", "properties": props, "geometry": reproject_geometry(g, crs) if g else None})
    return out, crs, note


def summarise(features: list, crs: CRS) -> dict:
    types = {}
    for f in features:
        t = (f.get("geometry") or {}).get("type", "None")
        types[t] = types.get(t, 0) + 1
    b = bbox(features)
    cols = []
    for f in features[:200]:
        for k in (f.get("properties") or {}):
            if k not in cols:
                cols.append(k)
    polys = [f for f in features if (f.get("geometry") or {}).get("type") in ("Polygon", "MultiPolygon")]
    area = sum(area_m2(f["geometry"]) for f in polys) if polys and len(polys) <= 20000 else None
    return {"crs": crs.to_dict(), "feature_count": len(features), "geometry_types": types, "bounds": b, "attributes": cols[:60],
            "polygon_area_m2": area, "has_polygons": bool(polys)}
