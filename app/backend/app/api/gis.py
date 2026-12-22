"""GIS workspace layout: which widgets are open, where they are, the basemap, layer settings and the camera.

Saved per user and per workspace (on the membership row), or per user when no workspace is open.
Only presentation state is stored here — never data, results or permissions.
"""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

from ..db import db, dumps, loads
from ..http import ApiError, Ctx, route
from ..util import now_iso

ID = r"^[A-Za-z0-9:_\-.]{1,120}$"
HEX = r"^#[0-9A-Fa-f]{6}$"


class WidgetState(BaseModel):
    type: str = Field(pattern=r"^[a-z0-9\-]{2,40}$")
    x: float = Field(ge=-5000, le=20000)
    y: float = Field(ge=-5000, le=20000)
    w: float = Field(ge=120, le=20000)
    h: float = Field(ge=40, le=20000)
    z: int = Field(ge=0, le=100000)
    mode: Literal["normal", "minimized", "maximized"] = "normal"
    dock: Optional[Literal["left", "right"]] = None


class LayerState(BaseModel):
    id: str = Field(pattern=ID)
    kind: Literal["workspace", "labels", "area"]
    name: str = Field(min_length=1, max_length=80)
    visible: bool = True
    opacity: float = Field(ge=0, le=1, default=1)
    color: Optional[str] = Field(default=None, pattern=HEX)
    area_id: Optional[str] = Field(default=None, pattern=ID)


class Camera(BaseModel):
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-85.1, le=85.1)
    zoom: float = Field(ge=0, le=24)
    bearing: float = Field(ge=-360, le=360, default=0)
    pitch: float = Field(ge=0, le=85, default=0)


class LayoutIn(BaseModel):
    widgets: list[WidgetState] = Field(default_factory=list, max_length=40)
    layers: list[LayerState] = Field(default_factory=list, max_length=60)
    basemap: Literal["satellite", "streets", "terrain"] = "satellite"
    camera: Optional[Camera] = None
    rail_collapsed: bool = False


class LayoutQ(BaseModel):
    workspace_id: Optional[str] = Field(default=None, pattern=ID)


def _member(ctx: Ctx, wid: str) -> dict:
    m = db.one("SELECT m.* FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.workspace_id=:w AND m.user_id=:u",
               {"w": wid, "u": ctx.user.id})
    if not m:
        raise ApiError(404, "not_found", "Workspace not found.")
    return m


@route("GET", "/gis/layout", query=LayoutQ, tags=["gis"], summary="My saved GIS workspace layout")
def get_layout(ctx: Ctx):
    wid = ctx.query.workspace_id
    raw = _member(ctx, wid)["ui_layout"] if wid else (db.one("SELECT gis_layout FROM users WHERE id=:id", {"id": ctx.user.id}) or {}).get("gis_layout")
    return {"workspace_id": wid, "layout": loads(raw or "{}", {}) or None}


@route("PUT", "/gis/layout", query=LayoutQ, body=LayoutIn, tags=["gis"], summary="Save my GIS workspace layout")
def put_layout(ctx: Ctx):
    wid = ctx.query.workspace_id
    data = ctx.body.model_dump()
    data["saved_at"] = now_iso()
    s = dumps(data)
    if len(s) > 64_000:
        raise ApiError(413, "too_large", "The layout is too large to save.")
    if wid:
        _member(ctx, wid)
        db.execute("UPDATE workspace_members SET ui_layout=:s WHERE workspace_id=:w AND user_id=:u", {"s": s, "w": wid, "u": ctx.user.id})
    else:
        db.execute("UPDATE users SET gis_layout=:s WHERE id=:id", {"s": s, "id": ctx.user.id})
    return {"ok": True, "saved_at": data["saved_at"]}
