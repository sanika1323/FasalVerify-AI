"""Widgets, workspaces, layouts and templates."""
from __future__ import annotations

import json
from typing import Any, Optional

from pydantic import BaseModel, Field, field_validator

from .. import audit
from ..db import db, dumps, loads
from ..http import ApiError, Ctx, route
from ..services import widgets as W
from ..services import workspaces as WS
from ..util import new_id, now_iso


class WidgetDataQuery(BaseModel):
    season: Optional[str] = None
    district: Optional[str] = None
    taluka: Optional[str] = None
    village: Optional[str] = None
    config: Optional[str] = Field(default=None, description="JSON-encoded widget configuration")


class LayoutItem(BaseModel):
    i: str = Field(min_length=1, max_length=40)
    type: str
    x: int = Field(ge=0, le=11)
    y: int = Field(ge=0, le=500)
    w: int = Field(ge=1, le=12)
    h: int = Field(ge=1, le=20)
    minimized: bool = False
    hidden: bool = False
    config: dict[str, Any] = {}

    @field_validator("type")
    @classmethod
    def known(cls, v):
        if v not in W.REGISTRY:
            raise ValueError(f"unknown widget type '{v}'")
        return v


class LayoutIn(BaseModel):
    layout: list[LayoutItem] = Field(max_length=60)
    version: Optional[int] = None


class WorkspaceIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    template_id: Optional[str] = None
    blank: bool = False


class WorkspacePatch(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=60)
    is_default: Optional[bool] = None


class TemplateIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    role_id: Optional[str] = None
    is_role_default: bool = False


def _filters(ctx: Ctx) -> W.Filters:
    q = ctx.query
    season = q.season or ctx.user.preferences.get("season") or db.scalar("SELECT code FROM seasons WHERE is_current=1")
    f = W.Filters(season=season, district=q.district or None, taluka=q.taluka or None, village=q.village or None)
    # Jurisdiction check on explicit filters
    vs = ctx.user.village_scope()
    if vs is not None:
        allowed = set(vs)
        if f.village and f.village not in allowed:
            raise ApiError(403, "out_of_jurisdiction", "That village is outside your assigned jurisdiction.")
        if f.taluka and not any(v.startswith(f.taluka + "-") for v in allowed):
            raise ApiError(403, "out_of_jurisdiction", "That taluka is outside your assigned jurisdiction.")
        if f.district and not any(v.startswith(f.district + "-") for v in allowed):
            raise ApiError(403, "out_of_jurisdiction", "That district is outside your assigned jurisdiction.")
    return f


@route("GET", "/widgets/catalogue", perm="dashboard.view", tags=["dashboard"], summary="Widget library available to the user")
def catalogue(ctx: Ctx):
    return {"items": W.catalogue(ctx.user)}


@route("GET", "/widgets/{widget_type}/data", perm="dashboard.view", query=WidgetDataQuery, tags=["dashboard"], summary="Data for one widget")
def widget_data(ctx: Ctx):
    wt = W.REGISTRY.get(ctx.path["widget_type"])
    if not wt:
        raise ApiError(404, "unknown_widget", "Unknown widget type.")
    if not ctx.user.can(wt.perm):
        raise ApiError(403, "forbidden", f"Your role cannot view “{wt.title}”.", {"required": wt.perm})
    try:
        cfg = json.loads(ctx.query.config) if ctx.query.config else {}
    except json.JSONDecodeError:
        raise ApiError(422, "validation_error", "config must be JSON.")
    f = _filters(ctx)
    data = wt.fn(ctx.user, f, cfg)
    data["season"] = f.season
    data["generated_at"] = now_iso()
    return data


# ------------------------------------------------------------------ workspaces
def _ws(ctx: Ctx, wid: str) -> dict:
    w = db.one("SELECT * FROM user_workspaces WHERE id=:id AND user_id=:u", {"id": wid, "u": ctx.user.id})
    if not w:
        raise ApiError(404, "not_found", "Workspace not found.")
    return w


def _visible_layout(ctx, layout):
    for it in layout:
        wt = W.REGISTRY.get(it["type"])
        it["allowed"] = bool(wt and ctx.user.can(wt.perm))
    return layout


@route("GET", "/dashboards", perm="dashboard.view", tags=["dashboard"], summary="List own workspaces")
def list_workspaces(ctx: Ctx):
    WS.ensure_workspace(ctx.user)
    rows = db.all("SELECT w.id, w.name, w.position, w.is_default, w.updated_at, l.version FROM user_workspaces w JOIN widget_layouts l ON l.workspace_id=w.id WHERE w.user_id=:u ORDER BY w.position",
                  {"u": ctx.user.id})
    return {"items": rows}


@route("POST", "/dashboards", perm="dashboard.view", body=WorkspaceIn, status=201, tags=["dashboard"], summary="Create a workspace")
def create_workspace(ctx: Ctx):
    if db.scalar("SELECT COUNT(*) AS n FROM user_workspaces WHERE user_id=:u", {"u": ctx.user.id}) >= 12:
        raise ApiError(409, "limit_reached", "You can keep up to 12 workspaces. Delete one first.")
    layout: list = []
    if ctx.body.template_id:
        t = db.one("SELECT layout FROM dashboard_templates WHERE id=:id", {"id": ctx.body.template_id})
        if not t:
            raise ApiError(404, "not_found", "Template not found.")
        layout = WS._fresh_ids(loads(t["layout"]))
    elif not ctx.body.blank:
        layout = WS.role_default_layout(ctx.user)
    wid = WS.create_workspace(ctx.user.id, ctx.body.name.strip(), layout)
    audit.record("workspace.created", "workspace", actor=ctx.user, entity_type="workspace", entity_id=wid, ip=ctx.ip)
    return {"id": wid}


@route("PATCH", "/dashboards/{wid}", perm="dashboard.view", body=WorkspacePatch, tags=["dashboard"], summary="Rename or set default")
def patch_workspace(ctx: Ctx):
    w = _ws(ctx, ctx.path["wid"])
    if ctx.body.name:
        db.execute("UPDATE user_workspaces SET name=:n, updated_at=:t WHERE id=:id", {"n": ctx.body.name.strip(), "t": now_iso(), "id": w["id"]})
    if ctx.body.is_default:
        db.execute("UPDATE user_workspaces SET is_default=0 WHERE user_id=:u", {"u": ctx.user.id})
        db.execute("UPDATE user_workspaces SET is_default=1 WHERE id=:id", {"id": w["id"]})
    return {"ok": True}


@route("DELETE", "/dashboards/{wid}", perm="dashboard.view", tags=["dashboard"], summary="Delete a workspace")
def delete_workspace(ctx: Ctx):
    w = _ws(ctx, ctx.path["wid"])
    if db.scalar("SELECT COUNT(*) AS n FROM user_workspaces WHERE user_id=:u", {"u": ctx.user.id}) <= 1:
        raise ApiError(409, "last_workspace", "You must keep at least one workspace.")
    db.execute("DELETE FROM user_workspaces WHERE id=:id", {"id": w["id"]})
    if w["is_default"]:
        nxt = db.one("SELECT id FROM user_workspaces WHERE user_id=:u ORDER BY position LIMIT 1", {"u": ctx.user.id})
        db.execute("UPDATE user_workspaces SET is_default=1 WHERE id=:id", {"id": nxt["id"]})
    audit.record("workspace.deleted", "workspace", actor=ctx.user, entity_type="workspace", entity_id=w["id"], ip=ctx.ip, detail={"name": w["name"]})
    return {"ok": True}


@route("POST", "/dashboards/{wid}/duplicate", perm="dashboard.view", status=201, tags=["dashboard"], summary="Duplicate a workspace")
def duplicate_workspace(ctx: Ctx):
    w = _ws(ctx, ctx.path["wid"])
    lay = db.one("SELECT layout FROM widget_layouts WHERE workspace_id=:id", {"id": w["id"]})
    wid = WS.create_workspace(ctx.user.id, (w["name"] + " (copy)")[:60], WS._fresh_ids(loads(lay["layout"])))
    return {"id": wid}


@route("GET", "/dashboards/{wid}/layout", perm="dashboard.view", tags=["dashboard"], summary="Get a workspace layout")
def get_layout(ctx: Ctx):
    w = _ws(ctx, ctx.path["wid"])
    lay = db.one("SELECT * FROM widget_layouts WHERE workspace_id=:id", {"id": w["id"]})
    return {"workspace": w, "layout": _visible_layout(ctx, loads(lay["layout"], [])), "version": lay["version"],
            "has_previous": bool(lay["previous_layout"]), "updated_at": lay["updated_at"]}


@route("PUT", "/dashboards/{wid}/layout", perm="dashboard.view", body=LayoutIn, tags=["dashboard"], summary="Save a workspace layout")
def save_layout(ctx: Ctx):
    w = _ws(ctx, ctx.path["wid"])
    cur = db.one("SELECT * FROM widget_layouts WHERE workspace_id=:id", {"id": w["id"]})
    if ctx.body.version is not None and ctx.body.version != cur["version"]:
        raise ApiError(409, "version_conflict", "This layout was changed in another window. Reload to get the latest version.",
                       {"current_version": cur["version"]})
    ids = [i.i for i in ctx.body.layout]
    if len(ids) != len(set(ids)):
        raise ApiError(422, "validation_error", "Widget instance IDs must be unique.")
    new = [i.model_dump() for i in ctx.body.layout]
    for it in new:
        it.pop("allowed", None)
    db.execute("UPDATE widget_layouts SET previous_layout=layout, layout=:l, version=version+1, updated_at=:t WHERE workspace_id=:id",
               {"l": dumps(new), "t": now_iso(), "id": w["id"]})
    db.execute("UPDATE user_workspaces SET updated_at=:t WHERE id=:id", {"t": now_iso(), "id": w["id"]})
    return {"version": cur["version"] + 1, "has_previous": True}


@route("POST", "/dashboards/{wid}/restore-previous", perm="dashboard.view", tags=["dashboard"], summary="Restore the previously saved layout")
def restore_previous(ctx: Ctx):
    w = _ws(ctx, ctx.path["wid"])
    cur = db.one("SELECT * FROM widget_layouts WHERE workspace_id=:id", {"id": w["id"]})
    if not cur["previous_layout"]:
        raise ApiError(409, "no_previous", "There is no earlier saved layout to restore.")
    db.execute("UPDATE widget_layouts SET layout=previous_layout, previous_layout=layout, version=version+1, updated_at=:t WHERE workspace_id=:id",
               {"t": now_iso(), "id": w["id"]})
    return get_layout(ctx)


@route("POST", "/dashboards/{wid}/reset", perm="dashboard.view", tags=["dashboard"], summary="Reset to the role default layout")
def reset_layout(ctx: Ctx):
    w = _ws(ctx, ctx.path["wid"])
    db.execute("UPDATE widget_layouts SET previous_layout=layout, layout=:l, version=version+1, updated_at=:t WHERE workspace_id=:id",
               {"l": dumps(WS.role_default_layout(ctx.user)), "t": now_iso(), "id": w["id"]})
    return get_layout(ctx)


@route("GET", "/dashboard-templates", perm="dashboard.view", tags=["dashboard"], summary="Dashboard templates")
def templates(ctx: Ctx):
    rows = db.all("SELECT t.id, t.name, t.role_id, r.name AS role_name, t.is_role_default, t.layout, t.created_at FROM dashboard_templates t LEFT JOIN roles r ON r.id=t.role_id ORDER BY t.is_role_default DESC, t.name")
    for r in rows:
        lay = loads(r.pop("layout"), [])
        r["widgets"] = len(lay)
        r["preview"] = [{"x": i["x"], "y": i["y"], "w": i["w"], "h": i["h"], "type": i["type"]} for i in lay]
    return {"items": rows}


@route("POST", "/dashboards/{wid}/save-as-template", perm="dashboard.templates", body=TemplateIn, status=201, tags=["dashboard"],
       summary="Publish a workspace as a template (optionally a role default)")
def save_template(ctx: Ctx):
    w = _ws(ctx, ctx.path["wid"])
    lay = db.one("SELECT layout FROM widget_layouts WHERE workspace_id=:id", {"id": w["id"]})
    if ctx.body.role_id and not db.one("SELECT id FROM roles WHERE id=:r", {"r": ctx.body.role_id}):
        raise ApiError(422, "validation_error", "Unknown role.")
    if ctx.body.is_role_default and ctx.body.role_id:
        db.execute("UPDATE dashboard_templates SET is_role_default=0 WHERE role_id=:r", {"r": ctx.body.role_id})
    tid = new_id("tpl")
    db.insert("dashboard_templates", {"id": tid, "name": ctx.body.name, "role_id": ctx.body.role_id, "layout": lay["layout"],
                                      "is_role_default": 1 if ctx.body.is_role_default and ctx.body.role_id else 0, "created_by": ctx.user.id, "created_at": now_iso()})
    audit.record("dashboard.template_published", "workspace", actor=ctx.user, entity_type="template", entity_id=tid, ip=ctx.ip,
                 detail={"role": ctx.body.role_id, "role_default": ctx.body.is_role_default})
    return {"id": tid}


@route("DELETE", "/dashboard-templates/{tid}", perm="dashboard.templates", tags=["dashboard"], summary="Delete a custom template")
def delete_template(ctx: Ctx):
    t = db.one("SELECT * FROM dashboard_templates WHERE id=:id", {"id": ctx.path["tid"]})
    if not t:
        raise ApiError(404, "not_found", "Template not found.")
    if t["id"].startswith("tpl_") and t["created_by"] is None:
        raise ApiError(409, "system_template", "Built-in role templates cannot be deleted.")
    db.execute("DELETE FROM dashboard_templates WHERE id=:id", {"id": t["id"]})
    return {"ok": True}
