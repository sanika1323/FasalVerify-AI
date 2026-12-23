"""The greenness job end to end: a scene is simulated for parcels with known leaf area, uploaded, and estimated back."""
import csv
import io
import json
from datetime import date

import numpy as np
import pytest

from app.geo.crs import WGS84
from app.geo.raster import Affine, write_geotiff
from app.services import canopy as C
from app.services import greenness as GR
from conftest import Client
from test_project_platform import PW, up, wait

LEAF_AREA = [0.0, 0.0, 1.0, 2.0, 4.0]
STACK = [*C.BANDS, "B08", "SCL"]


def _reflectance(lai):
    """Band reflectance of one canopy, from the same physics model but with its own leaf properties."""
    import prosail
    soil = np.interp(C.WAVELENGTHS, C.CENTRES, [0.10, 0.12, 0.14, 0.16, 0.17, 0.18, 0.22, 0.19])
    s = prosail.run_prosail(n=1.5, cab=40, car=8, cbrown=0.1, cw=0.015, cm=0.007, lai=lai, lidfa=55, hspot=0.1, tts=49, tto=5, psi=60, rsoil0=soil)
    values = {b: s[w].mean() for b, w in C.WINDOWS.items()}
    return {**values, "B08": s[np.abs(C.WAVELENGTHS - 832.8) <= 53].mean()}


def make_scene(folder, bands=STACK, cloudy=(), size=10, cols=10, rows=5):
    px, lon0, lat0 = 0.0001, 77.6, 20.9
    H, W = rows * size, cols * size
    cube = {b: np.zeros((H, W)) for b in STACK}
    rng = np.random.default_rng(1); feats = []
    for r in range(rows):
        look = _reflectance(LEAF_AREA[r])
        for c in range(cols):
            part = (slice(r * size, (r + 1) * size), slice(c * size, (c + 1) * size))
            for b, v in look.items():
                cube[b][part] = v * (1 + rng.normal(0, 0.02, (size, size)))
            cube["SCL"][part] = 9 if (r, c) in cloudy else 5 if LEAF_AREA[r] == 0 else 4
            x0, y0, x1, y1 = lon0 + c * size * px, lat0 - r * size * px, lon0 + (c + 1) * size * px, lat0 - (r + 1) * size * px
            feats.append({"type": "Feature", "properties": {"parcel_id": f"R{r}C{c}"}, "geometry": {"type": "Polygon", "coordinates": [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]}})
    stored = np.stack([cube[b] if b == "SCL" else cube[b] * 10000 for b in bands]).astype("uint16")
    write_geotiff(str(folder / "S2_2026-11-26.tif"), stored, Affine(px, 0, lon0, 0, -px, lat0), WGS84, nodata=0, band_names=list(bands),
                  scales=[1.0 if b == "SCL" else 0.0001 for b in bands])
    (folder / "parcels.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": feats}))
    return [lon0, lat0 - H * px, lon0 + W * px, lat0]


def project_with(c, folder, name, **scene):
    folder.mkdir(); b = make_scene(folder, **scene)
    w = c.get("/workspaces").json()["items"][0]["id"]
    p = c.post(f"/workspaces/{w}/projects", json={"name": name, "category": "agriculture"}).json()["id"]
    image, parcels = up(c, w, p, folder / "S2_2026-11-26.tif"), up(c, w, p, folder / "parcels.geojson")
    ring = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]
    a = c.post(f"/workspaces/{w}/aois", json={"name": "All", "geometry": {"type": "Polygon", "coordinates": [ring]}, "source": "extent", "project_id": p}).json()
    c.patch(f"/aois/{a['id']}", json={"confirmed": True})
    before = c.get(f"/projects/{p}/greenness/options").json()
    f = wait(c, c.post(f"/projects/{p}/pipelines/parcel-features", json={"aoi_id": a["id"], "parcels_dataset_id": parcels["id"], "raster_ids": [image["id"]]}).json()["id"])
    return p, f, before


@pytest.fixture(scope="module")
def user(server):
    c = Client(server)
    assert c.post("/auth/signup", json={"full_name": "Green Tester", "email": "green.tester@example.com", "password": PW, "accept_terms": True}).status_code == 201
    c.csrf = c.s.cookies.get("fv_csrf")
    assert c.post("/workspaces", json={"name": "Greenness test", "scope_mode": "single", "area_ids": ["fx:AMR"]}).status_code == 201
    return c


def rows_of(c, job):
    return {r["parcel_id"]: r for r in csv.DictReader(io.StringIO(c.get(f"/jobs/{job['id']}/files/greenness.csv").text))}


def test_estimates_follow_known_leaf_area(user, tmp_path):
    p, f, before = project_with(user, tmp_path / "a", "Known canopies", cloudy={(4, 0)})
    assert not before["ready"] and "feature engineering" in before["reason"]
    o = user.get(f"/projects/{p}/greenness/options").json()
    assert o["ready"] and o["image_date"] == "2026-11-26" and o["features_job_id"] == f["id"]
    j = wait(user, user.post(f"/projects/{p}/pipelines/greenness", json={"features_job_id": f["id"], "image_date": o["image_date"]}).json()["id"])
    rows = rows_of(user, j)
    lai = [np.median([float(rows[f"R{r}C{c}"]["lai"]) for c in range(1, 10)]) for r in range(5)]
    chl = [np.median([float(rows[f"R{r}C{c}"]["chlorophyll"]) for c in range(1, 10)]) for r in range(5)]
    assert lai[0] < 0.3 and lai[1] < lai[2] < lai[3] < lai[4] and chl[1] < chl[2] < chl[3] < chl[4]
    assert abs(lai[2] - 1.0) < 0.5 and abs(lai[3] - 2.0) < 0.9 and abs(lai[4] - 4.0) < 1.5
    assert rows["R4C0"]["quality"] == "no_data" and rows["R4C0"]["lai"] == ""        # a cloudy parcel gets no value
    assert rows["R0C1"]["quality"] == "bare_or_sparse" and rows["R3C3"]["quality"] == "ok" and int(rows["R3C3"]["pixels"]) == 64   # edges left out
    assert j["summary"]["parcels"] == 50 and j["summary"]["scores_on_simulated_crops"]["lai"]["r2"] > 0.6
    shapes = user.get(f"/jobs/{j['id']}/files/parcels_greenness.geojson").json()["features"]
    assert len(shapes) == 50 and shapes[0]["geometry"]["type"] == "Polygon"
    assert [x["kind"] for x in user.get(f"/projects/{p}/jobs?kind=predict").json()["items"]] == []    # nothing else was started


def test_missing_bands_are_named(user, tmp_path):
    p, f, _ = project_with(user, tmp_path / "b", "Few bands", bands=["B03", "B04", "B08", "SCL"])
    o = user.get(f"/projects/{p}/greenness/options").json()
    assert not o["ready"] and "B05" in o["reason"] and "B11" in o["reason"]


def test_requests_are_checked(user, tmp_path):
    p, f, _ = project_with(user, tmp_path / "c", "Checks")
    other = user.get("/workspaces").json()["items"][0]["id"]
    q = user.post(f"/workspaces/{other}/projects", json={"name": "Another", "category": "agriculture"}).json()["id"]
    run = lambda pid, **b: user.post(f"/projects/{pid}/pipelines/greenness", json={"features_job_id": f["id"], "image_date": "2026-11-26", **b}).status_code
    assert run(q) == 422 and run(p, image_date="2999-01-01") == 422 and run(p, image_date="soon") == 422


def test_date_and_sun():
    assert GR._date_in("Sentinel-2 L2A 2026-11-26") == "2026-11-26" and GR._date_in("T43QHD_20261216T052231_B04") == "2026-12-16"
    assert GR._date_in("plot 12345678", None) is None
    assert C.solar_zenith(date(2026, 12, 16), 21.1) == pytest.approx(48.5, abs=1.5) and C.solar_zenith(date(2026, 6, 21), 21.1) < 25
