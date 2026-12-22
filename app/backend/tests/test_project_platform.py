"""Platform journey on generated data: projects and isolation, stacking, parcel features, Model Studio, verification,
Supervisor–Specialist agents with human approval, reports. (test_platform_realdata.py runs the same on the pilot data.)"""
import csv
import io
import json
import time

import numpy as np
import pytest

from conftest import Client
from app.geo.crs import WGS84
from app.geo.raster import Affine, write_geotiff

PW = "Kharif#Season2026"
CROPS = ["Cotton", "Tur (Pigeon pea)", "Fallow / harvested"]


def make_scene(tmp):
    """30×20 parcels of 10×10 px on a 10 m WGS 84 grid; three crops with distinct spectra (+ noise)."""
    rng = np.random.default_rng(7)
    W, H, px = 300, 200, 0.00009
    lon0, lat0 = 77.60, 20.95
    t = Affine(px, 0, lon0, 0, -px, lat0)
    truth = rng.integers(0, 3, size=(20, 30))
    spectra = {0: (600, 800, 700, 3200, 1500), 1: (500, 700, 500, 4200, 1300), 2: (1100, 1300, 1600, 2000, 2600)}  # B02 B03 B04 B08 B11
    cube = np.zeros((5, H, W), dtype="uint16")
    for r in range(20):
        for c in range(30):
            s = spectra[int(truth[r, c])]
            for b in range(5):
                cube[b, r * 10:(r + 1) * 10, c * 10:(c + 1) * 10] = np.clip(rng.normal(s[b], s[b] * 0.08, (10, 10)), 1, 9000)
    paths = []
    for b, name in enumerate(["B02", "B03", "B04", "B08", "B11"]):
        p = tmp / f"{name}.tif"
        write_geotiff(str(p), cube[b:b + 1], t, WGS84, nodata=0, scales=[0.0001])
        paths.append(p)
    feats, obs, dcs = [], [], []
    for r in range(20):
        for c in range(30):
            pid = f"P-{r:02d}{c:02d}"
            x0, y0 = lon0 + (c * 10 + 1) * px, lat0 - (r * 10 + 1) * px
            x1, y1 = lon0 + (c * 10 + 9) * px, lat0 - (r * 10 + 9) * px
            feats.append({"type": "Feature", "properties": {"parcel_id": pid}, "geometry": {"type": "Polygon", "coordinates": [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]}})
            crop = CROPS[int(truth[r, c])]
            if (r * 30 + c) % 3 == 0:
                obs.append({"parcel_id": pid, "observed_crop": crop})
            decl = crop if (r * 30 + c) % 7 else CROPS[(int(truth[r, c]) + 1) % 3]
            dcs.append({"dcs_id": f"D{r}{c}", "parcel_id": pid, "declared_crop": "" if decl.startswith("Fallow") else decl,
                        "declared_sown": "N" if decl.startswith("Fallow") else "Y", "declared_area_ha": "0.62"})
    (tmp / "parcels.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": feats}))
    for name, rows in (("observations.csv", obs), ("dcs.csv", dcs)):
        with open(tmp / name, "w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
    return paths, [lon0, lat0 - H * px, lon0 + W * px, lat0]


def up(c, wid, pid, path):
    r = c.post(f"/workspaces/{wid}/datasets", data=open(path, "rb").read(), headers={"X-Filename": path.name, "Content-Type": "application/octet-stream", "X-Project-Id": pid})
    assert r.status_code == 201, r.text
    return r.json()


def wait(c, jid):
    for _ in range(300):
        j = c.get(f"/jobs/{jid}").json()
        if j["status"] not in ("queued", "running"):
            assert j["status"] == "succeeded", (j["error"], j["logs"][-4:])
            return j
        time.sleep(0.2)
    raise AssertionError("job timeout")


def test_platform_journey(server, tmp_path):
    c = Client(server)
    assert c.post("/auth/signup", json={"full_name": "Platform Tester", "email": "platform.tester@example.com", "password": PW, "accept_terms": True}).status_code == 201
    c.csrf = c.s.cookies.get("fv_csrf")
    w = c.post("/workspaces", json={"name": "Platform test", "scope_mode": "single", "area_ids": ["fx:AMR"]}).json()
    p = c.post(f"/workspaces/{w['id']}/projects", json={"name": "Crop verification", "category": "agriculture"}).json()
    other = c.post(f"/workspaces/{w['id']}/projects", json={"name": "Other", "category": "custom"}).json()
    assert p["template"] == "fasalverify_crop" and other["template"] == "generic_geospatial" and p["my_role"] == "owner"
    assert c.post(f"/workspaces/{w['id']}/projects", json={"name": "Crop verification", "category": "agriculture"}).status_code == 409

    bands, bounds = make_scene(tmp_path)
    ids = [up(c, w["id"], p["id"], b)["id"] for b in bands]
    parcels = up(c, w["id"], p["id"], tmp_path / "parcels.geojson")
    obs = up(c, w["id"], p["id"], tmp_path / "observations.csv")
    dcs = up(c, w["id"], p["id"], tmp_path / "dcs.csv")
    assert c.get(f"/workspaces/{w['id']}/datasets?project={other['id']}").json()["items"] == []
    rd = c.get(f"/projects/{p['id']}/readiness").json()
    assert rd["scene_groups"][0]["dataset_ids"] and rd["suggestions"]["parcels"][0]["dataset_id"] == parcels["id"]
    # other project's dataset cannot be used here
    od = up(c, w["id"], other["id"], tmp_path / "dcs.csv")
    assert c.put(f"/projects/{p['id']}/datasets/{od['id']}/role", json={"role": "dcs"}).status_code == 404

    sj = wait(c, c.post(f"/projects/{p['id']}/pipelines/stack", json={"dataset_ids": ids, "name": "S2 scene", "band_names": ["B02", "B03", "B04", "B08", "B11"], "role": "optical"}).json()["id"])
    stack = c.get(f"/datasets/{sj['summary']['dataset_id']}").json()
    assert stack["meta"]["bands"] == 5 and stack["meta"]["scales"][0] == pytest.approx(0.0001) and stack["derived_from"] == ids
    assert not c.get(f"/projects/{p['id']}/readiness").json()["scene_groups"]           # stacked sources are no longer suggested
    for did, role in ((parcels["id"], "parcels"), (dcs["id"], "dcs"), (obs["id"], "labels")):
        assert c.put(f"/projects/{p['id']}/datasets/{did}/role", json={"role": role}).status_code == 200
    ring = [[bounds[0], bounds[1]], [bounds[2], bounds[1]], [bounds[2], bounds[3]], [bounds[0], bounds[3]], [bounds[0], bounds[1]]]
    a = c.post(f"/workspaces/{w['id']}/aois", json={"name": "Scene", "geometry": {"type": "Polygon", "coordinates": [ring]}, "source": "extent", "project_id": p["id"]}).json()
    c.patch(f"/aois/{a['id']}", json={"confirmed": True})
    fj = wait(c, c.post(f"/projects/{p['id']}/pipelines/parcel-features", json={"aoi_id": a["id"], "parcels_dataset_id": parcels["id"], "raster_ids": [stack["id"]]}).json()["id"])
    assert fj["summary"]["parcels"] == 600 and "NDVI_mean" in fj["summary"]["features"] and "BSI_mean" in fj["summary"]["features"]
    feats = c.get(f"/jobs/{fj['id']}/table?role=features&limit=3").json()
    ndvi = float(feats["rows"][0]["NDVI_mean"]); assert -1 < ndvi < 1

    tj = wait(c, c.post(f"/projects/{p['id']}/pipelines/train", json={"task": "crop_type", "features_job_id": fj["id"], "labels_dataset_id": obs["id"], "label_column": "observed_crop"}).json()["id"])
    m = c.get(f"/models/{tj['summary']['model_id']}").json()
    assert m["metrics"]["accuracy"] > 0.9 and "Spatial block" in m["metrics"]["cv"] and m["status"] == "trained"
    assert c.post(f"/projects/{p['id']}/pipelines/predict", json={"features_job_id": fj["id"], "model_ids": {"crop_type": m["id"]}}).status_code == 422
    assert c.post(f"/models/{m['id']}/decision", json={"decision": "approve", "note": "metrics reviewed"}).json()["status"] == "approved"

    r = c.post(f"/projects/{p['id']}/agent-runs", json={"max_parcels": 10}).json()
    for _ in range(300):
        r = c.get(f"/agent-runs/{r['id']}").json()
        if r["status"] not in ("queued", "running"):
            break
        time.sleep(0.2)
    assert r["status"] == "waiting_approval", r["error"]
    assert {s["agent"] for s in r["steps"]} >= {"supervisor", "orchestrator", "crop_intelligence", "dcs_reconciliation", "field_investigation"}
    ver = c.get(f"/projects/{p['id']}/verification").json()["items"][0]
    oc = ver["summary"]["outcomes"]
    assert oc.get("discrepancy", 0) >= 60 and oc.get("match", 0) >= 400            # ~1 in 7 declarations were changed
    ap = [x for x in c.get(f"/projects/{p['id']}/approvals").json()["items"] if x["status"] == "pending"][0]
    assert c.post(f"/approvals/{ap['id']}", json={"decision": "reject"}).status_code == 422       # a rejection needs a reason
    assert c.post(f"/approvals/{ap['id']}", json={"decision": "approve", "comment": "go"}).status_code == 200
    for _ in range(300):
        r = c.get(f"/agent-runs/{r['id']}").json()
        if r["status"] not in ("queued", "running", "waiting_approval"):
            break
        time.sleep(0.2)
    assert r["status"] == "succeeded", r["error"]
    assigned = c.get(f"/verification/{ver['id']}/cases?status=field_assigned").json()
    assert assigned["total"] == 10
    case = assigned["items"][0]
    assert c.post(f"/cases/{case['id']}", json={"action": "observe", "observed_crop": "Cotton", "note": "seen"}).json()["status"] == "observed"
    assert c.post(f"/cases/{case['id']}", json={"action": "decide", "officer_outcome": "declaration_differs", "note": "field check"}).json()["status"] == "closed"
    rep = c.get(f"/projects/{p['id']}/reports").json()["items"][0]
    h = c.get(f"/reports/{rep['id']}/files/report.html?inline=1")
    assert h.status_code == 200 and "<script" not in h.text and "frame-ancestors 'self'" in h.headers["content-security-policy"]
    assert "fraud" not in json.dumps(c.get(f"/verification/{ver['id']}/cases?limit=500").json()).lower()
    st = c.get(f"/projects/{p['id']}/status").json()
    assert st["completed"] == st["total"]
    # nothing leaks into the other project
    for path in ("models", "agent-runs", "jobs", "reports", "verification"):
        assert c.get(f"/projects/{other['id']}/{path}").json()["items"] == [], path
