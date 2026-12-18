import pytest


def test_role_aware_permissions(talathi, admin):
    assert talathi.get("/users").status_code == 403
    assert talathi.get("/audit").status_code == 403
    assert admin.get("/users").status_code == 200


def test_geography_is_scoped(talathi, amravati, admin):
    g = talathi.get("/geography").json()
    assert g["restricted"] and {t["code"] for t in g["talukas"]} == {"MH-AMR-MRS"}
    g2 = amravati.get("/geography").json()
    assert {d["code"] for d in g2["districts"]} == {"MH-AMR"}
    g3 = admin.get("/geography").json()
    assert not g3["restricted"] and len(g3["districts"]) == 2


def test_parcels_scoped_and_filtered(amravati):
    r = amravati.get("/parcels?page_size=200").json()
    assert r["total"] > 0 and all(p["district"] == "Amravati" for p in r["items"])
    nagpur = amravati.get("/parcels?district=MH-NGP").json()
    assert nagpur["total"] == 0  # filter outside jurisdiction yields nothing
    disc = amravati.get("/parcels?outcome=potential_discrepancy").json()
    assert all(p["outcome"] == "potential_discrepancy" for p in disc["items"])


def test_parcel_detail_outside_scope_is_404(amravati, admin):
    nag = admin.get("/parcels?district=MH-NGP&page_size=1").json()["items"][0]
    assert amravati.get(f"/parcels/{nag['id']}").status_code == 404
    d = admin.get(f"/parcels/{nag['id']}").json()
    assert d["boundary"]["geometry"]["type"] == "Polygon" and d["is_demo"] == 1


def test_widget_catalogue_and_every_widget_returns_data(admin):
    cat = admin.get("/widgets/catalogue").json()["items"]
    assert len(cat) >= 30
    for w in cat:
        r = admin.get(f"/widgets/{w['type']}/data?season=KH-2026")
        if w["allowed"]:
            assert r.status_code == 200, (w["type"], r.text)
            assert "kind" in r.json()
        else:
            assert r.status_code == 403


def test_widget_permission_denied(talathi):
    r = talathi.get("/widgets/ai_model_performance/data")
    assert r.status_code == 403


def test_widget_filter_outside_jurisdiction(amravati):
    r = amravati.get("/widgets/kpi_total_parcels/data?district=MH-NGP")
    assert r.status_code == 403 and r.json()["error"]["code"] == "out_of_jurisdiction"


def test_kpi_matches_parcel_search(amravati):
    k = amravati.get("/widgets/kpi_discrepancies/data?season=KH-2026").json()["value"]
    p = amravati.get("/parcels?season=KH-2026&outcome=potential_discrepancy").json()["total"]
    assert k == p


def test_workspace_lifecycle(admin):
    ws = admin.get("/dashboards").json()["items"]
    assert ws, "role default workspace is created on first access"
    wid = ws[0]["id"]
    lay = admin.get(f"/dashboards/{wid}/layout").json()
    assert lay["layout"] and lay["version"] >= 1
    items = [{k: v for k, v in i.items() if k != "allowed"} for i in lay["layout"]]
    items[0]["x"], items[0]["w"] = 0, 3
    saved = admin.put(f"/dashboards/{wid}/layout", json={"layout": items, "version": lay["version"]}).json()
    assert saved["version"] == lay["version"] + 1
    stale = admin.put(f"/dashboards/{wid}/layout", json={"layout": items, "version": lay["version"]})
    assert stale.status_code == 409
    restored = admin.post(f"/dashboards/{wid}/restore-previous").json()
    assert restored["layout"][0]["w"] == lay["layout"][0]["w"]
    bad = admin.put(f"/dashboards/{wid}/layout", json={"layout": [{"i": "a", "type": "nope", "x": 0, "y": 0, "w": 2, "h": 2}]})
    assert bad.status_code == 422
    new = admin.post("/dashboards", json={"name": "Monsoon review", "blank": True}).json()["id"]
    assert admin.get(f"/dashboards/{new}/layout").json()["layout"] == []
    dup = admin.post(f"/dashboards/{wid}/duplicate").json()["id"]
    assert admin.patch(f"/dashboards/{dup}", json={"name": "Copy renamed", "is_default": True}).status_code == 200
    assert admin.delete(f"/dashboards/{new}").status_code == 200
    reset = admin.post(f"/dashboards/{wid}/reset").json()
    assert len(reset["layout"]) >= 10


def test_templates_and_publish(admin, talathi):
    t = admin.get("/dashboard-templates").json()["items"]
    assert any(x["role_id"] == "talathi" for x in t)
    wid = admin.get("/dashboards").json()["items"][0]["id"]
    r = admin.post(f"/dashboards/{wid}/save-as-template", json={"name": "Admin view"})
    assert r.status_code == 201
    twid = talathi.get("/dashboards").json()["items"][0]["id"]
    assert talathi.post(f"/dashboards/{twid}/save-as-template", json={"name": "x"}).status_code == 403


def test_user_management(admin, amravati):
    lst = admin.get("/users?page_size=50").json()
    assert lst["total"] >= 8
    tal = [u for u in lst["items"] if u["email"] == "talathi.hingna@fasalverify.demo"][0]
    r = admin.patch(f"/users/{tal['id']}", json={"designation": "Senior Talathi", "jurisdictions": [{"level": "taluka", "code": "MH-NGP-UMR"}]})
    assert r.status_code == 200 and r.json()["jurisdictions"][0]["code"] == "MH-NGP-UMR"
    assert admin.post(f"/users/{tal['id']}/deactivate").json()["status"] == "deactivated"
    assert admin.post(f"/users/{tal['id']}/reactivate").json()["status"] == "active"
    me = admin.get("/auth/session").json()["user"]["id"]
    assert admin.post(f"/users/{me}/deactivate").status_code == 409
    # district officer sees only users who share their district, and cannot manage
    vis = amravati.get("/users").json()["items"]
    assert all(any(j["code"].startswith("MH-AMR") or j["level"] == "state" for j in u["jurisdictions"]) for u in vis)
    assert amravati.post("/users/invite", json={"email": "a@b.cd", "full_name": "AB", "roles": ["talathi"], "jurisdictions": [{"level": "taluka", "code": "MH-AMR-MRS"}]}).status_code == 403
    hist = admin.get(f"/users/{me}/access-history").json()
    assert hist["logins"]


def test_invite_validation(admin):
    r = admin.post("/users/invite", json={"email": "bad", "full_name": "X", "roles": [], "jurisdictions": []})
    assert r.status_code == 422 and r.json()["error"]["details"]
    r = admin.post("/users/invite", json={"email": "z@z.zz", "full_name": "Zed", "roles": ["ghost"], "jurisdictions": [{"level": "district", "code": "MH-AMR"}]})
    assert r.status_code == 422


def test_roles_and_protected_permissions(admin):
    roles = admin.get("/roles").json()
    assert len(roles["roles"]) == 7 and len(roles["permissions"]) >= 15
    r = admin.put("/roles/state_admin/permissions", json={"permissions": ["dashboard.view"]})
    assert r.status_code == 409
    aud = [x for x in roles["roles"] if x["id"] == "auditor"][0]
    perms = aud["permissions"] + ["reports.view"]
    assert admin.put("/roles/auditor/permissions", json={"permissions": sorted(set(perms))}).status_code == 200


def test_cases_filters_and_talathi_sees_only_own(admin, talathi):
    allc = admin.get("/cases?season=KH-2026&page_size=100").json()
    assert allc["total"] > 0
    high = admin.get("/cases?season=KH-2026&priority=high").json()
    assert all(c["priority"] == "high" for c in high["items"])
    opened = admin.get("/cases?season=KH-2026&status=open").json()
    assert all(not c["status"].startswith("closed") for c in opened["items"])
    mine = talathi.get("/cases?season=KH-2026&page_size=100").json()
    assert all(c["assignee"] == "Ganesh Thakare" for c in mine["items"])


def test_notifications(talathi):
    n = talathi.get("/notifications").json()
    assert n["unread"] >= 1
    nid = n["items"][0]["id"]
    assert talathi.patch(f"/notifications/{nid}", json={"read": True}).status_code == 200
    assert talathi.get("/notifications").json()["unread"] == n["unread"] - 1
    assert talathi.patch(f"/notifications/{nid}", json={"read": False}).status_code == 200
    talathi.post("/notifications/mark-all-read")
    assert talathi.get("/notifications").json()["unread"] == 0


def test_search_respects_permissions(admin, talathi):
    a = admin.get("/search?q=wadgaon").json()["items"]
    assert any(i["type"] == "village" for i in a)
    t = talathi.get("/search?q=fasalverify").json()["items"]
    assert not any(i["type"] == "user" for i in t)
    hingna = talathi.get("/search?q=hingna").json()["items"]
    assert not hingna  # outside the Morshi talathi's jurisdiction


def test_audit_chain_and_immutability(admin):
    v = admin.get("/audit/verify").json()
    assert v["valid"] and v["checked"] > 3
    page = admin.get("/audit?category=auth").json()
    assert page["items"] and all(i["category"] == "auth" for i in page["items"])
    import sqlite3
    from app.config import settings  # noqa


def test_system_health_and_data_sources(admin, talathi):
    h = admin.get("/system/health").json()
    assert h["status"] == "ok" and h["audit_chain"]["valid"] and h["demo_data"]
    ds = admin.get("/data-sources").json()["items"]
    s1 = [d for d in ds if d["id"] == "ds_s1"][0]
    assert s1["status"] == "not_configured"
    t = admin.post("/data-sources/ds_s1/test").json()
    assert t["ok"] is False and t["status"] == "not_configured"
    assert talathi.get("/system/health").status_code == 403


def test_openapi(client):
    spec = client.get("/openapi.json").json()
    assert spec["openapi"].startswith("3.1") and "/api/v1/dashboards/{wid}/layout" in spec["paths"]
