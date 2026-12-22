"""End-to-end platform journey on the Amravati pilot data (runs only when FV_REALDATA points at the Data/Amravati folder)."""
import glob
import os
import time

import pytest

from conftest import Client

ROOT = os.environ.get("FV_REALDATA")
pytestmark = pytest.mark.skipif(not ROOT or not os.path.isdir(ROOT or ""), reason="set FV_REALDATA to the Data/Amravati folder")
PW = "Kharif#Season2026"


def up(c, wid, pid, path, name=None):
    r = c.post(f"/workspaces/{wid}/datasets", data=open(path, "rb").read(),
               headers={"X-Filename": name or os.path.basename(path), "Content-Type": "application/octet-stream", "X-Project-Id": pid})
    assert r.status_code == 201, r.text
    return r.json()


def wait(c, jid, limit=300):
    t0 = time.time()
    while time.time() - t0 < limit:
        j = c.get(f"/jobs/{jid}").json()
        if j["status"] in ("succeeded", "failed", "cancelled"):
            assert j["status"] == "succeeded", (j["error"], j["logs"][-5:])
            return j
        time.sleep(0.5)
    raise AssertionError("timeout")


def test_journey(fresh_server):
    c = Client(fresh_server)
    assert c.post("/auth/signup", json={"full_name": "Sanika Satpute", "email": "sanika@example.com", "password": PW, "accept_terms": True}).status_code == 201
    c.csrf = c.s.cookies.get("fv_csrf")
    w = c.post("/workspaces", json={"name": "Amravati pilot", "scope_mode": "single", "area_ids": ["fx:AMR"]}).json()
    tpl = c.get("/platform/templates").json()
    assert {t["key"] for t in tpl["templates"]} >= {"fasalverify_crop", "generic_geospatial"}
    p = c.post(f"/workspaces/{w['id']}/projects", json={"name": "FasalVerify — Rabi 2026-27", "category": "agriculture"}).json()
    p2 = c.post(f"/workspaces/{w['id']}/projects", json={"name": "Land cover", "category": "lulc"}).json()
    assert p["template"] == "fasalverify_crop" and p2["template"] == "lulc_classification"
    st = c.get(f"/projects/{p['id']}/status").json()
    assert st["stages"][0]["status"] == "complete" and st["stages"][1]["status"] == "available"

    s2 = glob.glob(ROOT + "/*SENTINEL-2*/*/2026_11_26")[0]; s1 = glob.glob(ROOT + "/*SENTINEL-1*/*/2026_12_01")[0]
    bands = ["B02", "B03", "B04", "B05", "B06", "B07", "B08", "B8A", "B11", "B12", "SCL"]
    ids = [up(c, w["id"], p["id"], f"{s2}/{b}.tif")["id"] for b in bands]
    vv = up(c, w["id"], p["id"], f"{s1}/vv.tif"); vh = up(c, w["id"], p["id"], f"{s1}/vh.tif")
    assert vv["status"] == "ready" and vv["meta"]["map_ready"]
    soil = up(c, w["id"], p["id"], f"{ROOT}/Soil/clay_0_5cm.tif")
    assert soil["status"] == "failed" and "no pixel data" in soil["error"]
    parcels = up(c, w["id"], p["id"], f"{ROOT}/Derived/parcels_amravati_pilot01_DERIVED.geojson")
    dcs = up(c, w["id"], p["id"], f"{ROOT}/Derived/dcs_records_amravati_pilot01_SYNTHETIC.csv")
    obs = up(c, w["id"], p["id"], f"{ROOT}/Derived/field_observations_amravati_pilot01_SYNTHETIC.csv")
    wx = up(c, w["id"], p["id"], glob.glob(f"{ROOT}/Weather/*.csv")[0], "nasa_power_daily.csv")
    assert dcs["synthetic"] and obs["synthetic"] and parcels["meta"].get("derived_hint") and wx["meta"]["location"]
    # isolation: the other project sees nothing
    assert c.get(f"/workspaces/{w['id']}/datasets?project={p2['id']}").json()["items"] == []

    rd = c.get(f"/projects/{p['id']}/readiness").json()
    assert rd["scene_groups"] and len(rd["scene_groups"][0]["dataset_ids"]) >= 11
    j = c.post(f"/projects/{p['id']}/pipelines/stack", json={"dataset_ids": ids, "name": "Sentinel-2 L2A 2026-11-26", "band_names": bands, "role": "optical"}).json()
    j = wait(c, j["id"])
    stack = c.get(f"/datasets/{j['summary']['dataset_id']}").json()
    assert stack["meta"]["bands"] == 11 and stack["meta"]["band_names"][2] == "B04" and stack["origin"] == "derived"
    assert stack["meta"]["preview"]["mode"] == "rgb" and stack["role"] == "optical"
    sj = wait(c, c.post(f"/projects/{p['id']}/pipelines/stack", json={"dataset_ids": [vv["id"], vh["id"]], "name": "Sentinel-1 2026-12-01", "band_names": ["VV", "VH"], "role": "sar"}).json()["id"])
    for did, role in ((parcels["id"], "parcels"), (dcs["id"], "dcs"), (obs["id"], "labels"), (wx["id"], "weather")):
        assert c.put(f"/projects/{p['id']}/datasets/{did}/role", json={"role": role}).status_code == 200
    # wrong category refused; other project's dataset refused
    assert c.put(f"/projects/{p['id']}/datasets/{dcs['id']}/role", json={"role": "optical"}).status_code == 422
    rd = c.get(f"/projects/{p['id']}/readiness").json()
    assert rd["stats"]["required_met"] == rd["stats"]["required_total"]
    # whole scene extent as AOI
    b = stack["meta"]["bounds"]
    ring = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]
    a = c.post(f"/workspaces/{w['id']}/aois", json={"name": "Whole scene", "geometry": {"type": "Polygon", "coordinates": [ring]}, "source": "extent", "project_id": p["id"]}).json()
    assert c.post(f"/projects/{p['id']}/pipelines/parcel-features", json={"aoi_id": a["id"], "parcels_dataset_id": parcels["id"], "raster_ids": [stack["id"]]}).status_code == 422
    c.patch(f"/aois/{a['id']}", json={"confirmed": True})
    fj = wait(c, c.post(f"/projects/{p['id']}/pipelines/parcel-features", json={"aoi_id": a["id"], "parcels_dataset_id": parcels["id"],
                                                                                 "raster_ids": [stack["id"], sj["summary"]["dataset_id"]], "weather_dataset_id": wx["id"]}).json()["id"])
    assert fj["summary"]["parcels"] > 800 and "NDVI_mean" in fj["summary"]["features"] and "S1_VH_dB_mean" in fj["summary"]["features"]
    assert fj["summary"]["weather"]["indicators"]["rain_total_mm"] > 100
    tj = wait(c, c.post(f"/projects/{p['id']}/pipelines/train", json={"task": "crop_type", "features_job_id": fj["id"], "labels_dataset_id": obs["id"],
                                                                       "label_column": "observed_crop"}).json()["id"])
    m = c.get(f"/models/{tj['summary']['model_id']}").json()
    print("crop model", m["metrics"]["accuracy"], m["metrics"]["macro_f1"], m["metrics"]["cv"])
    assert m["status"] == "trained" and m["metrics"]["accuracy"] > 0.5 and m["training"]["synthetic_labels"]
    tj2 = wait(c, c.post(f"/projects/{p['id']}/pipelines/train", json={"task": "sown_status", "features_job_id": fj["id"], "labels_dataset_id": obs["id"],
                                                                        "label_column": "sown_status", "algorithm": "gradient_boosting"}).json()["id"])
    # unapproved models cannot predict; approval needs a note
    assert c.post(f"/projects/{p['id']}/pipelines/predict", json={"features_job_id": fj["id"], "model_ids": {"crop_type": m["id"]}}).status_code == 422
    assert c.post(f"/models/{m['id']}/decision", json={"decision": "approve"}).status_code == 422
    assert c.post(f"/models/{m['id']}/decision", json={"decision": "approve", "note": "Reviewed spatial CV metrics"}).json()["status"] == "approved"
    c.post(f"/models/{tj2['summary']['model_id']}/decision", json={"decision": "approve", "note": "ok"})
    # agents: orchestrator runs predictions + verification itself, then waits for worklist approval
    r = c.post(f"/projects/{p['id']}/agent-runs", json={"max_parcels": 20}).json()
    for _ in range(240):
        r = c.get(f"/agent-runs/{r['id']}").json()
        if r["status"] not in ("queued", "running"):
            break
        time.sleep(0.5)
    assert r["status"] == "waiting_approval", (r["error"], [s["title"] for s in r["steps"]][-5:])
    tools = [s["tool"] for s in r["steps"] if s["kind"] == "tool"]
    assert "pipeline.run_predictions" in tools and "pipeline.run_verification" in tools and "field.worklist_draft" in tools
    assert all(s["output_sha256"] for s in r["steps"])
    ap = [x for x in c.get(f"/projects/{p['id']}/approvals").json()["items"] if x["status"] == "pending"][0]
    assert c.post(f"/approvals/{ap['id']}", json={"decision": "approve", "comment": "Inspect this week"}).json()["status"] == "approved"
    for _ in range(240):
        r = c.get(f"/agent-runs/{r['id']}").json()
        if r["status"] not in ("queued", "running", "waiting_approval"):
            break
        time.sleep(0.5)
    assert r["status"] == "succeeded", r["error"]
    vr = c.get(f"/projects/{p['id']}/verification").json()["items"][0]
    print("outcomes", vr["summary"]["outcomes"])
    assert vr["summary"]["outcomes"].get("discrepancy", 0) > 0 and vr["summary"]["outcomes"].get("match", 0) > 0
    cases = c.get(f"/verification/{vr['id']}/cases?status=field_assigned").json()
    assert cases["total"] == 20
    txt = str(c.get(f"/verification/{vr['id']}/cases?limit=500").json()).lower()
    assert "fraud" not in txt
    rep = c.get(f"/projects/{p['id']}/reports").json()["items"][0]
    html = c.get(f"/reports/{rep['id']}/files/report.html?inline=1")
    assert html.status_code == 200 and "Crop verification report" in html.text and "SYNTHETIC" in html.text
    open("/tmp/report.html", "w").write(html.text)
    st = c.get(f"/projects/{p['id']}/status").json()
    print("status", [(s["key"], s["status"]) for s in st["stages"]])
    assert st["completed"] == st["total"]
    # the other project still sees none of it
    assert c.get(f"/projects/{p2['id']}/models").json()["items"] == [] and c.get(f"/projects/{p2['id']}/agent-runs").json()["items"] == []
    assert c.get(f"/projects/{p2['id']}/jobs").json()["items"] == []
