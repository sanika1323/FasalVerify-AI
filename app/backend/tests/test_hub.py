"""Workspace Hub: drafts, counts, coverage summary and the activity feed."""
import pytest
from conftest import Client

PW = "Kharif#Season2026"


def _user(server, email, name):
    c = Client(server)
    assert c.post("/auth/signup", json={"full_name": name, "email": email, "password": PW, "accept_terms": True}).status_code == 201
    c.csrf = c.s.cookies.get("fv_csrf")
    return c


@pytest.fixture(scope="module")
def hub(server):
    return _user(server, "hub.owner@example.com", "Hema Hub")


def test_draft_then_geography_then_active(hub, server):
    assert hub.post("/workspaces", json={"name": "No areas", "scope_mode": "single"}).status_code == 422       # not a draft → needs an area
    d = hub.post("/workspaces", json={"name": "Nagpur Kharif 2026", "description": "Draft first", "scope_mode": "single",
                                      "season_kind": "kharif", "season_year": 2026, "draft": True})
    assert d.status_code == 201, d.text
    w = d.json()
    assert w["status"] == "draft" and w["geographies"] == [] and w["zone_count"] == 0 and w["dataset_count"] == 0
    lst = hub.get("/workspaces", params={"status": "all"}).json()
    assert lst["counts"] == {"total": 1, "active": 0, "draft": 1, "archived": 0}
    assert [x["id"] for x in hub.get("/workspaces", params={"status": "draft"}).json()["items"]] == [w["id"]]
    assert hub.get("/workspaces").json()["items"] == []                       # default list = active only
    assert hub.post(f"/workspaces/{w['id']}/activate").status_code == 422    # still no geography
    assert hub.post(f"/workspaces/{w['id']}/geographies", json={"area_id": "fx:NGP"}).status_code == 201
    a = hub.post(f"/workspaces/{w['id']}/activate").json()
    assert a["status"] == "active"
    assert a["coverage"] == {"countries": ["India"], "states": ["Maharashtra"], "districts": ["Nagpur"], "areas": ["Nagpur"]}
    # a second, archived workspace and a deletable draft
    m = hub.post("/workspaces", json={"name": "Vidarbha", "scope_mode": "multi", "area_ids": ["fx:NGP", "fx:AMR"]}).json()
    assert sorted(m["coverage"]["districts"]) == ["Amravati", "Nagpur"]
    hub.post(f"/workspaces/{m['id']}/archive")
    dr = hub.post("/workspaces", json={"name": "Throwaway", "scope_mode": "multi", "draft": True}).json()
    assert hub.get("/workspaces", params={"status": "all"}).json()["counts"] == {"total": 3, "active": 1, "draft": 1, "archived": 1}
    assert hub.delete(f"/workspaces/{dr['id']}").status_code == 200           # drafts can be deleted directly
    assert hub.delete(f"/workspaces/{w['id']}").status_code == 409            # active ones must be archived first
    # activity across my workspaces, newest first, with the responsible person
    feed = hub.get("/activity/workspaces", params={"limit": 10}).json()["items"]
    assert feed[0]["action"] == "workspace.archived"          # the deleted draft is no longer mine, so its events are gone
    acts = [f["action"] for f in feed]
    assert "workspace.activated" in acts and "workspace.archived" in acts
    assert all(f["actor_name"] == "Hema Hub" for f in feed)
    # someone else sees none of it
    other = _user(server, "hub.other@example.com", "Ola Other")
    assert other.get("/activity/workspaces").json()["items"] == []
    assert other.get("/workspaces", params={"status": "all"}).json()["counts"]["total"] == 0
    assert other.post(f"/workspaces/{w['id']}/activate").status_code == 404
