"""Geography search and project workspaces (uses the local test place file, never the internet)."""
import pytest
from conftest import Client

PW = "Kharif#Season2026"


def _user(server, email, name):
    c = Client(server)
    r = c.post("/auth/signup", json={"full_name": name, "email": email, "password": PW, "accept_terms": True})
    assert r.status_code == 201, r.text
    c.csrf = c.s.cookies.get("fv_csrf")
    return c


@pytest.fixture(scope="module")
def owner(server):
    return _user(server, "owner.ws@example.com", "Wanda Owner")


@pytest.fixture(scope="module")
def other(server):
    return _user(server, "other.ws@example.com", "Omar Other")


def test_geography_search_hierarchy_and_boundaries(owner):
    r = owner.get("/geo/search", params={"q": "mahar"}).json()
    assert [i["id"] for i in r["items"]] == ["fx:MH"] and r["items"][0]["level"] == "state"
    assert owner.get("/geo/search", params={"q": "nag", "level": "district"}).json()["items"][0]["name"] == "Nagpur"
    assert [i["id"] for i in owner.get("/geo/search", params={"q": "amr", "within": "fx:MH"}).json()["items"]] == ["fx:AMR"]
    assert owner.get("/geo/search", params={"q": "amr", "within": "fx:KA"}).json()["items"] == []
    kids = owner.get("/geo/areas/fx:IN/children").json()["items"]
    assert {k["id"] for k in kids} == {"fx:MH", "fx:KA"}
    area = owner.get("/geo/areas/fx:NGP").json()
    assert area["level"] == "district" and area["level_label"] == "District" and area["geometry"]["type"] == "Polygon"
    assert [round(v, 4) for v in area["bbox"]] == [78.5, 20.5, 79.7, 21.7] and [p["name"] for p in area["parents"]] == ["India", "Maharashtra"]
    hng = owner.get("/geo/areas/fx:HNG").json()
    assert hng["level_label"] == "Taluka / Tehsil"            # country-specific level names
    coord = owner.get("/geo/search", params={"q": "21.15, 79.09"}).json()["items"][0]
    assert coord["level"] == "coordinate" and coord["center"] == {"lat": 21.15, "lon": 79.09}
    assert owner.get("/geo/areas/fx:NOPE").status_code == 404
    assert Client(owner.base).get("/geo/search", params={"q": "nag"}).status_code == 401


def test_create_workspace_validates_and_makes_creator_owner(owner, other):
    bad = owner.post("/workspaces", json={"name": "X1", "scope_mode": "single", "area_ids": ["fx:NGP", "fx:AMR"]})
    assert bad.status_code == 422
    bad2 = owner.post("/workspaces", json={"name": "X2", "scope_mode": "multi", "area_ids": ["fx:NGP"], "season_kind": "custom"})
    assert bad2.status_code == 422
    unknown = owner.post("/workspaces", json={"name": "X3", "scope_mode": "single", "area_ids": ["fx:NGP"], "members": [{"email": "nobody@example.com", "role": "auditor"}]})
    assert unknown.status_code == 422 and unknown.json()["error"]["code"] == "unknown_members"
    r = owner.post("/workspaces", json={"name": "Nagpur Kharif Monitoring 2026", "description": "Pilot", "purpose": "Crop verification",
                                        "scope_mode": "single", "area_ids": ["fx:NGP"], "function": "gis_analyst", "season_kind": "kharif",
                                        "season_year": 2026, "period_start": "2026-06-01", "period_end": "2026-10-31",
                                        "members": [{"email": "other.ws@example.com", "role": "auditor"}]})
    assert r.status_code == 201, r.text
    w = r.json()
    assert w["my_role"] == "owner" and w["my_function"] == "gis_analyst" and w["member_count"] == 2
    assert [g["id"] for g in w["geographies"]] == ["fx:NGP"] and [round(v, 4) for v in w["bbox"]] == [78.5, 20.5, 79.7, 21.7]
    assert w["season_label"] == "Kharif" and w["season_year"] == 2026
    dup = owner.post("/workspaces", json={"name": "nagpur kharif monitoring 2026", "scope_mode": "single", "area_ids": ["fx:AMR"]})
    assert dup.status_code == 409
    # the auditor sees it read-only
    mine = other.get("/workspaces").json()["items"]
    assert [x["name"] for x in mine] == ["Nagpur Kharif Monitoring 2026"] and mine[0]["my_role"] == "auditor" and not mine[0]["can_manage"]
    assert other.patch(f"/workspaces/{w['id']}", json={"name": "Hijack"}).status_code == 403
    assert other.put(f"/workspaces/{w['id']}/map-state", json={"camera": {"lon": 1}}).status_code == 403
    assert other.post(f"/workspaces/{w['id']}/archive").status_code == 403


def test_workspace_management_lifecycle(owner, other, server):
    w = owner.post("/workspaces", json={"name": "Vidarbha multi-region", "scope_mode": "multi", "area_ids": ["fx:NGP", "fx:AMR"], "season_kind": "rabi", "season_year": 2026}).json()
    wid = w["id"]
    assert {g["id"] for g in w["geographies"]} == {"fx:NGP", "fx:AMR"} and [round(v, 4) for v in w["bbox"]] == [77.1, 20.3, 79.7, 21.7]
    # rename, describe, map state
    p = owner.patch(f"/workspaces/{wid}", json={"name": "Vidarbha districts", "description": "Two districts"}).json()
    assert p["name"] == "Vidarbha districts" and p["description"] == "Two districts"
    ms = owner.put(f"/workspaces/{wid}/map-state", json={"camera": {"lon": 78.4, "lat": 21.0, "height": 450000.0, "evil": "x"}, "selected_area_id": "fx:NGP"}).json()
    assert ms["map_state"]["camera"] == {"lon": 78.4, "lat": 21.0, "height": 450000.0}
    assert owner.get(f"/workspaces/{wid}").json()["map_state"]["selected_area_id"] == "fx:NGP"
    # geography scope
    assert owner.post(f"/workspaces/{wid}/geographies", json={"area_id": "fx:HNG"}).status_code == 201
    assert owner.post(f"/workspaces/{wid}/geographies", json={"area_id": "fx:HNG"}).status_code == 409
    assert owner.delete(f"/workspaces/{wid}/geographies/fx:HNG").status_code == 200
    assert owner.patch(f"/workspaces/{wid}", json={"scope_mode": "single"}).status_code == 422
    # members
    mem = owner.post(f"/workspaces/{wid}/members", json={"email": "other.ws@example.com", "role": "field_officer"}).json()["items"]
    assert [m["role"] for m in mem] == ["owner", "field_officer"]
    oid = mem[1]["user_id"]
    assert owner.patch(f"/workspaces/{wid}/members/{oid}", json={"role": "gis_analyst"}).json()["items"][1]["role"] == "gis_analyst"
    assert other.put(f"/workspaces/{wid}/map-state", json={"camera": {"lon": 78.0}}).status_code == 200   # analysts may save the view
    owner_id = mem[0]["user_id"]
    assert owner.delete(f"/workspaces/{wid}/members/{owner_id}").status_code == 409
    # duplicate copies configuration only
    d = owner.post(f"/workspaces/{wid}/duplicate").json()
    assert d["name"] == "Vidarbha districts (copy)" and d["member_count"] == 1 and len(d["geographies"]) == 2
    # archive -> restore -> archive -> delete (owner only)
    assert owner.delete(f"/workspaces/{wid}").status_code == 409
    assert owner.post(f"/workspaces/{wid}/archive").status_code == 200
    assert wid not in [x["id"] for x in owner.get("/workspaces").json()["items"]]
    assert wid in [x["id"] for x in owner.get("/workspaces", params={"status": "archived"}).json()["items"]]
    assert owner.post(f"/workspaces/{wid}/restore").status_code == 200
    assert owner.post(f"/workspaces/{wid}/archive").status_code == 200
    assert other.delete(f"/workspaces/{wid}").status_code == 403
    acts = [a["action"] for a in owner.get(f"/workspaces/{wid}/activity").json()["items"]]
    assert "workspace.created" in acts and "workspace.member_added" in acts and "workspace.archived" in acts
    assert owner.delete(f"/workspaces/{wid}").status_code == 200
    assert owner.get(f"/workspaces/{wid}").status_code == 404
    # someone outside the workspace cannot see it at all
    stranger = _user(server, "stranger.ws@example.com", "Sam Stranger")
    assert stranger.get(f"/workspaces/{d['id']}").status_code == 404
    # opening sets the most-recent order
    owner.post(f"/workspaces/{d['id']}/open")
    assert owner.get("/workspaces").json()["items"][0]["id"] == d["id"]
