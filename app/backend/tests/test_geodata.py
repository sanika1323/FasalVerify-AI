"""Upload → inspect → AOI → process → results, with real files and real clipping."""
import io
import time

import numpy as np
import pytest
import tifffile

from conftest import Client
import geofixtures as F

PW = "Kharif#Season2026"


@pytest.fixture(scope="module")
def env(server, tmp_path_factory):
    c = Client(server)
    assert c.post("/auth/signup", json={"full_name": "Geo Tester", "email": "geo.tester@example.com", "password": PW, "accept_terms": True}).status_code == 201
    c.csrf = c.s.cookies.get("fv_csrf")
    w = c.post("/workspaces", json={"name": "Geodata test", "scope_mode": "single", "area_ids": ["fx:NGP"], "study_region": "Vidarbha",
                                    "focus_lon": 79.05, "focus_lat": 21.15}).json()
    return c, w, tmp_path_factory.mktemp("geo")


def upload(c, wid, name, data):
    return c.post(f"/workspaces/{wid}/datasets", data=data, headers={"X-Filename": name, "Content-Type": "application/octet-stream"})


def test_workspace_fields(env):
    c, w, _ = env
    assert w["study_region"] == "Vidarbha" and w["focus"] == {"lon": 79.05, "lat": 21.15} and w["dataset_count"] == 0


def test_upload_and_inspect_formats(env):
    c, w, d = env
    arr, t = F.utm_raster(str(d / "s2.tif"))
    r = upload(c, w["id"], "sentinel_subset.tif", open(d / "s2.tif", "rb").read())
    assert r.status_code == 201, r.text
    ds = r.json()
    m = ds["meta"]
    assert ds["status"] == "ready" and ds["category"] == "raster"
    assert m["crs"]["epsg"] == 32644 and m["width"] == 600 and m["height"] == 500 and m["bands"] == 4 and m["nodata"] == 0
    assert m["resolution"] == [10.0, 10.0] and m["map_ready"] and "possibly multispectral" in ds["kind_label"]
    assert abs(m["bounds"][0] - 79.0) < 1e-6 and abs(m["bounds"][3] - 21.2) < 0.002          # UTM grid convergence
    assert m["preview"]["corners"][0][0] == pytest.approx(m["bounds"][0], abs=1e-6)
    png = c.get(f"/datasets/{ds['id']}/preview.png")
    assert png.status_code == 200 and png.content[:8] == b"\x89PNG\r\n\x1a\n"
    # a TIFF without georeferencing is kept but not treated as imagery that can be placed
    F.plain_tiff(str(d / "photo.tif"))
    p = upload(c, w["id"], "scan.tif", open(d / "photo.tif", "rb").read()).json()
    assert p["status"] == "ready" and p["meta"]["georeferenced"] is False and p["meta"]["map_ready"] is False and "without georeferencing" in p["kind_label"]
    # GeoJSON in UTM (old crs member) is converted to WGS 84
    x, y = F.UTM44.from_lonlat([79.01, 79.02, 79.02, 79.01, 79.01], [21.19, 21.19, 21.18, 21.18, 21.19])
    gj = upload(c, w["id"], "field.geojson", F.geojson_bytes({"type": "Polygon", "coordinates": [[[float(a), float(b)] for a, b in zip(x, y)]]}, "urn:ogc:def:crs:EPSG::32644")).json()
    assert gj["status"] == "ready" and gj["meta"]["crs"]["epsg"] == 32644 and gj["meta"]["feature_count"] == 1
    assert gj["meta"]["bounds"][0] == pytest.approx(79.01, abs=1e-6)
    feats = c.get(f"/datasets/{gj['id']}/features.geojson").json()
    assert feats["features"][0]["geometry"]["coordinates"][0][0][0] == pytest.approx(79.01, abs=1e-6)
    # GeoPackage and zipped shapefile
    F.gpkg(str(d / "plots.gpkg"), [(79.03, 21.17), (79.04, 21.17), (79.04, 21.16), (79.03, 21.16), (79.03, 21.17)])
    gp = upload(c, w["id"], "plots.gpkg", open(d / "plots.gpkg", "rb").read()).json()
    assert gp["status"] == "ready", gp["error"]
    assert gp["meta"]["feature_count"] == 1 and gp["meta"]["attributes"] == ["fid", "name"]
    sz = upload(c, w["id"], "plots.zip", F.shapefile_zip([(79.03, 21.17), (79.04, 21.17), (79.04, 21.16), (79.03, 21.16)])).json()
    assert sz["status"] == "ready", sz["error"]
    assert sz["meta"]["geometry_types"] == {"Polygon": 1} and sz["meta"]["attributes"] == ["NAME"]
    nop = upload(c, w["id"], "noprj.zip", F.shapefile_zip([(79.03, 21.17), (79.04, 21.17), (79.04, 21.16)], prj=False)).json()
    assert nop["status"] == "failed" and ".prj" in nop["error"]
    # CSV with coordinates
    csv = b"plot_id,lat,lon,crop\n1,21.15,79.05,Cotton\n2,21.16,79.06,Soybean\n"
    cv = upload(c, w["id"], "survey.csv", csv).json()
    assert cv["meta"]["row_count"] == 2 and cv["meta"]["coordinate_columns"] == {"lat": "lat", "lon": "lon"} and cv["has_features"]
    # unsupported types are refused with a clear message
    bad = upload(c, w["id"], "tool.exe", b"MZ....")
    assert bad.status_code == 422 and "not supported" in bad.json()["error"]["message"]
    lone = upload(c, w["id"], "plots.shp", b"x")
    assert lone.status_code == 422 and ".zip" in lone.json()["error"]["message"]
    lst = c.get(f"/workspaces/{w['id']}/datasets").json()["items"]
    assert len(lst) == 7
    assert c.get(f"/workspaces/{w['id']}").json()["dataset_count"] == 7


def _wait(c, jid, timeout=60):
    t0 = time.time()
    while time.time() - t0 < timeout:
        j = c.get(f"/jobs/{jid}").json()
        if j["status"] in ("succeeded", "failed", "cancelled"):
            return j
        time.sleep(0.3)
    raise AssertionError("job did not finish")


def test_aoi_and_processing(env):
    c, w, d = env
    items = c.get(f"/workspaces/{w['id']}/datasets").json()["items"]
    s2 = next(x for x in items if x["filename"] == "sentinel_subset.tif")
    src_before = c.get(f"/datasets/{s2['id']}/download").content
    # An irregular AOI inside the raster
    geom = {"type": "Polygon", "coordinates": [[[79.005, 21.195], [79.03, 21.197], [79.04, 21.18], [79.02, 21.17], [79.004, 21.178], [79.005, 21.195]]]}
    bad = c.post(f"/workspaces/{w['id']}/aois", json={"name": "x", "geometry": {"type": "Polygon", "coordinates": [[[0, 0], [1, 1], [0, 0]]]}})
    assert bad.status_code == 422
    a = c.post(f"/workspaces/{w['id']}/aois", json={"name": "North plots", "geometry": geom, "source": "polygon"}).json()
    assert 5e6 < a["area_m2"] < 1.2e7 and a["confirmed"] is False
    # processing needs a confirmed AOI
    r = c.post(f"/workspaces/{w['id']}/jobs", json={"aoi_id": a["id"], "dataset_ids": [s2["id"]]})
    assert r.status_code == 422 and r.json()["error"]["code"] == "aoi_not_confirmed"
    a = c.patch(f"/aois/{a['id']}", json={"confirmed": True}).json()
    assert a["confirmed"]
    job = c.post(f"/workspaces/{w['id']}/jobs", json={"aoi_id": a["id"], "dataset_ids": [s2["id"]], "index": {"dataset_id": s2["id"], "band_a": 4, "band_b": 3, "label": "NDVI"}}).json()
    assert job["status"] in ("queued", "running", "succeeded")
    j = _wait(c, job["id"])
    assert j["status"] == "succeeded", (j["error"], j["logs"][-3:])
    assert [s["status"] for s in j["stages"]] == ["done", "done", "skipped", "done", "done", "done", "done"]
    assert j["progress"] == 100 and j["summary"]["duration_s"] >= 0 and j["logs"]
    roles = {o["role"] for o in j["outputs"]}
    assert roles == {"clipped", "index", "aoi", "manifest"}
    clip = next(o for o in j["outputs"] if o["role"] == "clipped")
    tif = c.get(f"/jobs/{j['id']}/files/{clip['file']}")
    assert tif.status_code == 200
    out = tifffile.imread(io.BytesIO(tif.content))                    # (bands, h, w)
    with tifffile.TiffFile(io.BytesIO(tif.content)) as tf:
        g = tf.pages[0].geotiff_tags
        assert int(g["ProjectedCSTypeGeoKey"]) == 32644
        sx, sy = g["ModelPixelScale"][:2]; x0, y0 = g["ModelTiepoint"][3:5]
    assert sx == 10.0 and sy == 10.0
    # window is smaller than the source, and values inside equal the source at the same coordinates
    src_arr, src_t = F.utm_raster(str(d / "check.tif"))
    c0 = int(round((x0 - src_t.c) / 10)); r0 = int(round((src_t.f - y0) / 10))
    assert out.shape[0] == 4 and out.shape[1] < 500 and out.shape[2] < 600
    window = src_arr[:, r0:r0 + out.shape[1], c0:c0 + out.shape[2]]
    inside = out[0] != 0
    assert 0.3 < inside.mean() < 0.95                                 # irregular polygon: corners are masked
    assert np.array_equal(out[:, inside], window[:, inside])
    # pixel count inside matches the AOI area within one pixel ring
    assert abs(inside.sum() * 100 - a["area_m2"]) / a["area_m2"] < 0.03
    q = j["summary"]["quality"][0]
    assert q["valid_percent"] == pytest.approx(100.0)
    idx = next(f for f in j["summary"]["features"] if f.get("index"))["band_stats"][0]
    assert -1 <= idx["min"] <= idx["max"] <= 1 and sum(cl["percent"] for cl in idx["classes"]) == pytest.approx(100, abs=0.1)
    prev = next(o for o in j["outputs"] if o["role"] == "clipped")["preview"]
    assert c.get(f"/jobs/{j['id']}/files/{prev['file']}").content[:4] == b"\x89PNG"
    man = c.get(f"/jobs/{j['id']}/files/manifest.json").json()
    assert man["inputs"][0]["sha256"] and len(man["outputs"]) == 2
    # the source is untouched
    assert c.get(f"/datasets/{s2['id']}/download").content == src_before
    # path traversal is refused
    assert c.get(f"/jobs/{j['id']}/files/..%2F..%2Fsecret").status_code == 404


def test_alignment_of_two_rasters_and_upload_aoi(env):
    c, w, d = env
    F.wgs_raster(str(d / "dem.tif"))
    dem = upload(c, w["id"], "elevation.tif", open(d / "dem.tif", "rb").read()).json()
    assert dem["meta"]["crs"]["epsg"] == 4326 and "Single-band continuous" in dem["kind_label"]
    items = c.get(f"/workspaces/{w['id']}/datasets").json()["items"]
    s2 = next(x for x in items if x["filename"] == "sentinel_subset.tif")
    gp = next(x for x in items if x["filename"] == "plots.gpkg")
    a = c.post(f"/workspaces/{w['id']}/aois/from-dataset", json={"dataset_id": gp["id"]}).json()
    assert a["source"] == "upload" and a["name"] == "plots" and 1e6 < a["area_m2"] < 1.4e6
    c.patch(f"/aois/{a['id']}", json={"confirmed": True})
    job = c.post(f"/workspaces/{w['id']}/jobs", json={"aoi_id": a["id"], "dataset_ids": [s2["id"], dem["id"], gp["id"]], "align_to": s2["id"], "resampling": "bilinear"}).json()
    j = _wait(c, job["id"])
    assert j["status"] == "succeeded", (j["error"], j["logs"][-4:])
    aligned = [o for o in j["outputs"] if o["role"] == "aligned"]
    assert len(aligned) == 2 and all(o["crs"]["epsg"] == 32644 for o in aligned) and aligned[0]["size"] == aligned[1]["size"]
    assert any("kept as a reference layer" in l["msg"] for l in j["logs"])


def test_running_job_blocks_second_and_delete_rules(env):
    c, w, d = env
    items = c.get(f"/workspaces/{w['id']}/datasets").json()["items"]
    scan = next(x for x in items if x["filename"] == "scan.tif")
    aoi = c.get(f"/workspaces/{w['id']}/aois").json()["items"][0]
    r = c.post(f"/workspaces/{w['id']}/jobs", json={"aoi_id": aoi["id"], "dataset_ids": [scan["id"]]})
    j = _wait(c, r.json()["id"])
    assert j["status"] == "failed" and "no georeferencing" in j["error"]
    assert c.delete(f"/datasets/{scan['id']}").status_code == 200
    assert c.get(f"/datasets/{scan['id']}").status_code == 404
