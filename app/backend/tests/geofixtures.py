"""Builds small but real geospatial files for tests: GeoTIFFs, GeoJSON, GeoPackage, zipped Shapefile, CSV."""
import io
import json
import sqlite3
import struct
import zipfile

import numpy as np

from app.geo.crs import WGS84, from_epsg
from app.geo.raster import Affine, write_geotiff

UTM44 = from_epsg(32644)


def utm_raster(path, lon=79.0, lat=21.2, w=600, h=500, res=10.0, bands=4, nodata=0):
    x0, y0 = UTM44.from_lonlat(lon, lat)
    yy, xx = np.mgrid[0:h, 0:w]
    arr = np.stack([(xx + 1 + 100 * b + yy) % 5000 + 1 for b in range(bands)]).astype("uint16")
    t = Affine(res, 0, float(x0), 0, -res, float(y0))
    write_geotiff(path, arr, t, UTM44, nodata=nodata, band_names=[f"B{i + 1}" for i in range(bands)])
    return arr, t


def wgs_raster(path, lon=79.0, lat=21.2, w=400, h=300, res=0.0002):
    yy, xx = np.mgrid[0:h, 0:w]
    arr = (np.sin(xx / 20.0) + np.cos(yy / 15.0)).astype("float32")[None]
    t = Affine(res, 0, lon, 0, -res, lat)
    write_geotiff(path, arr, t, WGS84, nodata=float("nan"))
    return arr, t


def plain_tiff(path):
    import tifffile
    tifffile.imwrite(path, (np.random.rand(64, 64, 3) * 255).astype("uint8"), photometric="rgb")


def square(lon0, lat0, lon1, lat1):
    return {"type": "Polygon", "coordinates": [[[lon0, lat0], [lon1, lat0], [lon1, lat1], [lon0, lat1], [lon0, lat0]]]}


def geojson_bytes(geom, crs=None):
    fc = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"name": "Field 7"}, "geometry": geom}]}
    if crs:
        fc["crs"] = {"type": "name", "properties": {"name": crs}}
    return json.dumps(fc).encode()


def _wkb_polygon(ring):
    b = struct.pack("<BII", 1, 3, 1) + struct.pack("<I", len(ring))
    for x, y in ring:
        b += struct.pack("<dd", x, y)
    return b


def gpkg(path, ring, epsg=4326):
    con = sqlite3.connect(path)
    con.executescript("""
    CREATE TABLE gpkg_spatial_ref_sys (srs_name TEXT, srs_id INTEGER PRIMARY KEY, organization TEXT, organization_coordsys_id INTEGER, definition TEXT, description TEXT);
    CREATE TABLE gpkg_contents (table_name TEXT PRIMARY KEY, data_type TEXT, identifier TEXT);
    CREATE TABLE gpkg_geometry_columns (table_name TEXT, column_name TEXT, geometry_type_name TEXT, srs_id INTEGER, z INTEGER, m INTEGER);
    CREATE TABLE fields (fid INTEGER PRIMARY KEY, geom BLOB, name TEXT);
    """)
    con.execute("INSERT INTO gpkg_spatial_ref_sys VALUES ('x', ?, 'EPSG', ?, 'undefined', '')", (epsg, epsg))
    con.execute("INSERT INTO gpkg_contents VALUES ('fields', 'features', 'fields')")
    con.execute("INSERT INTO gpkg_geometry_columns VALUES ('fields', 'geom', 'POLYGON', ?, 0, 0)", (epsg,))
    blob = b"GP" + bytes([0, 0b00000001]) + struct.pack("<i", epsg) + _wkb_polygon(ring)
    con.execute("INSERT INTO fields (geom, name) VALUES (?, 'Plot A')", (blob,))
    con.commit(); con.close()


def shapefile_zip(ring_lonlat, prj=True):
    ring = list(ring_lonlat)
    if ring[0] != ring[-1]:
        ring.append(ring[0])
    # shapefile outer rings are clockwise
    area = sum((x1 - x0) * (y1 + y0) for (x0, y0), (x1, y1) in zip(ring[:-1], ring[1:]))
    if area < 0:
        ring = ring[::-1]
    xs = [p[0] for p in ring]; ys = [p[1] for p in ring]
    content = struct.pack("<I4d2I", 5, min(xs), min(ys), max(xs), max(ys), 1, len(ring)) + struct.pack("<I", 0) + b"".join(struct.pack("<2d", x, y) for x, y in ring)
    rec = struct.pack(">2I", 1, len(content) // 2) + content
    header = struct.pack(">7I", 9994, 0, 0, 0, 0, 0, (100 + len(rec)) // 2) + struct.pack("<2I4d4d", 1000, 5, min(xs), min(ys), max(xs), max(ys), 0, 0, 0, 0)
    shp = header + rec
    # dbf with one character field "NAME"
    fields = struct.pack("<11sc4xBB14x", b"NAME", b"C", 10, 0)
    hlen = 32 + 32 + 1
    dbf = struct.pack("<BBBBIHH20x", 3, 126, 1, 1, 1, hlen, 11) + fields + b"\r" + b" " + b"Plot B    " + b"\x1a"
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("plots.shp", shp); z.writestr("plots.dbf", dbf)
        if prj:
            z.writestr("plots.prj", 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["Degree",0.017453292519943295]]')
    return buf.getvalue()
