"""GIS workspace layout is saved per user and per workspace, validated, and private to its owner."""
from conftest import Client

PW = "Kharif#Season2026"
LAYOUT = {"widgets": [{"type": "layer-manager", "x": 20, "y": 30, "w": 360, "h": 480, "z": 3, "mode": "normal", "dock": "left"},
                      {"type": "overview", "x": 400, "y": 30, "w": 340, "h": 300, "z": 4, "mode": "minimized"}],
          "layers": [{"id": "ws-boundary", "kind": "workspace", "name": "Workspace boundary", "visible": True, "opacity": 0.8, "color": "#1F5E3B"},
                     {"id": "area:osm:R1", "kind": "area", "name": "Nagpur", "visible": False, "opacity": 0.5, "area_id": "osm:R1"}],
          "basemap": "streets", "camera": {"lon": 79.08, "lat": 21.14, "zoom": 9.5}}


def _user(server, email):
    c = Client(server)
    assert c.post("/auth/signup", json={"full_name": "Gis User", "email": email, "password": PW, "accept_terms": True}).status_code == 201
    c.csrf = c.s.cookies.get("fv_csrf")
    return c


def test_layout_roundtrip_and_isolation(server):
    a, b = _user(server, "gis.a@example.com"), _user(server, "gis.b@example.com")
    assert a.get("/gis/layout").json()["layout"] is None                      # nothing saved yet
    assert a.put("/gis/layout", json=LAYOUT).status_code == 200
    got = a.get("/gis/layout").json()["layout"]
    assert got["basemap"] == "streets" and got["widgets"][0]["dock"] == "left" and got["layers"][1]["visible"] is False
    assert b.get("/gis/layout").json()["layout"] is None                      # per user

    w = a.post("/workspaces", json={"name": "Layout test", "scope_mode": "single", "draft": True}).json()
    assert a.get("/gis/layout", params={"workspace_id": w["id"]}).json()["layout"] is None
    assert a.put("/gis/layout", params={"workspace_id": w["id"]}, json={**LAYOUT, "basemap": "terrain"}).status_code == 200
    assert a.get("/gis/layout", params={"workspace_id": w["id"]}).json()["layout"]["basemap"] == "terrain"
    assert a.get("/gis/layout").json()["layout"]["basemap"] == "streets"     # workspace layout is separate
    # someone who is not a member cannot read or write it
    assert b.get("/gis/layout", params={"workspace_id": w["id"]}).status_code == 404
    assert b.put("/gis/layout", params={"workspace_id": w["id"]}, json=LAYOUT).status_code == 404


def test_layout_validation(server):
    a = _user(server, "gis.c@example.com")
    bad = [{**LAYOUT, "basemap": "google"},
           {**LAYOUT, "widgets": [{**LAYOUT["widgets"][0], "type": "<script>"}]},
           {**LAYOUT, "layers": [{**LAYOUT["layers"][0], "color": "red"}]},
           {**LAYOUT, "camera": {"lon": 500, "lat": 0, "zoom": 3}}]
    for body in bad:
        assert a.put("/gis/layout", json=body).status_code == 422, body
