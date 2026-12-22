"""Geography endpoints and project workspaces.

A workspace is a named geographic context (one or several administrative areas), a season and a
team. Access is decided by workspace membership on the server: the person who creates a workspace
becomes its owner; owners and administrators manage members. A role chosen in the browser is never
taken as proof of privilege.
"""
from __future__ import annotations

from datetime import date
from typing import Literal, Optional

from pydantic import BaseModel, Field

from .. import audit
from ..db import db, dumps, loads
from ..http import ApiError, Ctx, route
from ..services import geo
from ..util import new_id, now_iso

ROLES = {
    "owner": "Workspace Owner", "admin": "Workspace Administrator", "gis_analyst": "GIS Analyst", "agri_officer": "Agriculture Officer",
    "field_officer": "Field Verification Officer", "data_analyst": "AI / Data Analyst", "auditor": "Auditor (read-only)",
}
MANAGE = {"owner", "admin"}
EDIT_MAP = {"owner", "admin", "gis_analyst", "agri_officer", "data_analyst"}
SEASONS = {"kharif": "Kharif", "rabi": "Rabi", "zaid": "Zaid / Summer", "annual": "All seasons", "custom": "Custom period"}
RoleT = Literal["owner", "admin", "gis_analyst", "agri_officer", "field_officer", "data_analyst", "auditor"]
MemberRoleT = Literal["admin", "gis_analyst", "agri_officer", "field_officer", "data_analyst", "auditor"]


# ------------------------------------------------------------------ geography
class GeoSearchQ(BaseModel):
    q: str = Field(min_length=2, max_length=120)
    level: Optional[Literal["country", "state", "district", "subdistrict", "village"]] = None
    within: Optional[str] = Field(default=None, max_length=64)
    limit: int = Field(default=8, ge=1, le=15)


def _geo_call(fn, *a, **kw):
    try:
        return fn(*a, **kw)
    except geo.GeoUnavailable as e:
        raise ApiError(503, "geo_unavailable", "Place search is unavailable right now. It needs internet access to OpenStreetMap services.",
                       {"reason": str(e)}) from e
    except LookupError as e:
        raise ApiError(404, "not_found", "That place could not be found.") from e


@route("GET", "/geo/search", query=GeoSearchQ, tags=["geography"], summary="Search places (countries, states, districts, villages, coordinates)")
def geo_search(ctx: Ctx):
    qp = ctx.query
    return {"items": _geo_call(geo.search, qp.q, qp.level, qp.within, qp.limit), "attribution": geo.ATTRIBUTION}


@route("GET", "/geo/areas/{area_id}", tags=["geography"], summary="One place with its boundary, extent and parents")
def geo_area(ctx: Ctx):
    return _geo_call(geo.get_area, ctx.path["area_id"])


@route("GET", "/geo/areas/{area_id}/children", tags=["geography"], summary="Administrative units directly inside a place")
def geo_children(ctx: Ctx):
    return {"items": _geo_call(geo.children, ctx.path["area_id"]), "attribution": geo.ATTRIBUTION}


@route("GET", "/geo/config", tags=["geography"], summary="Level names and workspace vocabularies")
def geo_config(ctx: Ctx):
    return {"levels": geo.LEVEL_ORDER, "level_labels": {k: v["labels"] for k, v in geo.LEVELS.items() if not k.startswith("_")},
            "roles": [{"id": k, "name": v} for k, v in ROLES.items()], "seasons": [{"id": k, "name": v} for k, v in SEASONS.items()],
            "provider": geo.provider().name, "attribution": geo.ATTRIBUTION}


# ------------------------------------------------------------------ workspaces
class MemberIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    role: MemberRoleT


class WorkspaceIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    description: Optional[str] = Field(default=None, max_length=600)
    purpose: Optional[str] = Field(default=None, max_length=200)
    icon: Optional[str] = Field(default=None, max_length=32)
    scope_mode: Literal["single", "multi"]
    area_ids: list[str] = Field(default_factory=list, max_length=25)
    draft: bool = False              # save basic information now, choose the geography later
    function: Optional[RoleT] = None
    season_kind: Optional[Literal["kharif", "rabi", "zaid", "annual", "custom"]] = None
    season_year: Optional[int] = Field(default=None, ge=2000, le=2100)
    period_start: Optional[date] = None
    period_end: Optional[date] = None
    members: list[MemberIn] = Field(default_factory=list, max_length=50)
    study_region: Optional[str] = Field(default=None, max_length=120)
    focus_lon: Optional[float] = Field(default=None, ge=-180, le=180)
    focus_lat: Optional[float] = Field(default=None, ge=-85, le=85)


class WorkspacePatch(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=80)
    description: Optional[str] = Field(default=None, max_length=600)
    purpose: Optional[str] = Field(default=None, max_length=200)
    icon: Optional[str] = Field(default=None, max_length=32)
    scope_mode: Optional[Literal["single", "multi"]] = None
    season_kind: Optional[Literal["kharif", "rabi", "zaid", "annual", "custom"]] = None
    season_year: Optional[int] = Field(default=None, ge=2000, le=2100)
    period_start: Optional[date] = None
    period_end: Optional[date] = None
    preferences: Optional[dict] = None
    study_region: Optional[str] = Field(default=None, max_length=120)
    focus_lon: Optional[float] = Field(default=None, ge=-180, le=180)
    focus_lat: Optional[float] = Field(default=None, ge=-85, le=85)


class MapStateIn(BaseModel):
    camera: dict = Field(default_factory=dict)
    selected_area_id: Optional[str] = Field(default=None, max_length=64)


class GeographyIn(BaseModel):
    area_id: str = Field(min_length=3, max_length=64)


class MemberPatch(BaseModel):
    role: MemberRoleT


class ListQ(BaseModel):
    status: Literal["active", "draft", "archived", "all"] = "active"


class ActivityQ(BaseModel):
    limit: int = Field(default=20, ge=1, le=100)


def _status(w: dict) -> str:
    return "archived" if w["status"] == "archived" else "draft" if w.get("is_draft") else "active"


def _coverage(areas: list[dict]) -> dict:
    """Country / state / district names for the workspace's areas, from the areas themselves and their parents."""
    out: dict[str, list[str]] = {"countries": [], "states": [], "districts": [], "areas": [a["name"] for a in areas]}
    key = {"country": "countries", "state": "states", "district": "districts"}
    for a in areas:
        for item in [*a.get("parents", []), {"name": a["name"], "level": a["level"]}]:
            k = key.get(item.get("level"))
            if k and item["name"] not in out[k]:
                out[k].append(item["name"])
    return out


def _membership(ctx: Ctx, wid: str) -> tuple[dict, dict]:
    w = db.one("SELECT * FROM workspaces WHERE id=:id", {"id": wid})
    m = db.one("SELECT * FROM workspace_members WHERE workspace_id=:w AND user_id=:u", {"w": wid, "u": ctx.user.id}) if w else None
    if not w or not m:
        raise ApiError(404, "not_found", "Workspace not found.")
    return w, m


def _require(m: dict, roles: set[str], what: str) -> None:
    if m["role"] not in roles:
        raise ApiError(403, "forbidden", f"Your role in this workspace ({ROLES[m['role']]}) cannot {what}.")


def _validate_period(season_kind, year, start, end) -> None:
    if start and end and end < start:
        raise ApiError(422, "validation_error", "The monitoring period ends before it starts.", [{"field": "period_end", "message": "Must be after the start date."}])
    if season_kind == "custom" and not (start and end):
        raise ApiError(422, "validation_error", "A custom season needs a start and end date.", [{"field": "period_start", "message": "Choose the monitoring period."}])


def _areas_for(wid: str) -> list[dict]:
    rows = db.all("SELECT a.* FROM workspace_geographies g JOIN administrative_areas a ON a.id=g.area_id WHERE g.workspace_id=:w ORDER BY g.added_at", {"w": wid})
    return [geo._row_to_area(r, with_geometry=False) for r in rows]


def _bbox_union(areas: list[dict]) -> list | None:
    bbs = [a["bbox"] for a in areas if a.get("bbox")]
    if not bbs:
        return None
    return [min(b[0] for b in bbs), min(b[1] for b in bbs), max(b[2] for b in bbs), max(b[3] for b in bbs)]


def _payload(w: dict, m: dict, detail: bool = False) -> dict:
    areas = _areas_for(w["id"])
    out = {"id": w["id"], "name": w["name"], "description": w["description"], "purpose": w["purpose"], "icon": w["icon"], "scope_mode": w["scope_mode"],
           "coverage": _coverage(areas), "zone_count": 0,
           "dataset_count": db.scalar("SELECT COUNT(*) AS n FROM geo_datasets WHERE workspace_id=:w", {"w": w["id"]}) or 0,
           "aoi_count": db.scalar("SELECT COUNT(*) AS n FROM aois WHERE workspace_id=:w", {"w": w["id"]}) or 0,
           "study_region": w.get("study_region"),
           "focus": {"lon": w["focus_lon"], "lat": w["focus_lat"]} if w.get("focus_lon") is not None and w.get("focus_lat") is not None else None,
           "season_kind": w["season_kind"], "season_label": SEASONS.get(w["season_kind"] or "", None), "season_year": w["season_year"],
           "period_start": w["period_start"], "period_end": w["period_end"], "status": _status(w), "created_at": w["created_at"],
           "updated_at": w["updated_at"], "archived_at": w["archived_at"], "my_role": m["role"], "my_role_label": ROLES[m["role"]],
           "my_function": m["function"], "geographies": areas, "bbox": _bbox_union(areas), "map_state": loads(w["map_state"], {}),
           "member_count": db.scalar("SELECT COUNT(*) AS n FROM workspace_members WHERE workspace_id=:w", {"w": w["id"]}),
           "can_manage": m["role"] in MANAGE, "can_edit_map": m["role"] in EDIT_MAP, "is_owner": m["role"] == "owner"}
    if detail:
        out["preferences"] = loads(w["preferences"], {})
        out["members"] = _members(w["id"])
    return out


def _members(wid: str) -> list[dict]:
    rows = db.all("SELECT m.user_id, m.role, m.function, m.added_at, u.full_name, u.email FROM workspace_members m JOIN users u ON u.id=m.user_id "
                  "WHERE m.workspace_id=:w ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.full_name", {"w": wid})
    return [{**r, "role_label": ROLES[r["role"]]} for r in rows]


def _resolve_members(ctx: Ctx, members: list[MemberIn]) -> list[tuple[dict, str]]:
    found, missing = [], []
    for mi in members:
        u = db.one("SELECT id, email, full_name, status FROM users WHERE lower(email)=:e", {"e": mi.email.strip().lower()})
        if not u or u["status"] != "active":
            missing.append(mi.email)
        elif u["id"] != ctx.user.id:
            found.append((u, mi.role))
    if missing:
        raise ApiError(422, "unknown_members", "Some people do not have an active FasalVerify AI account yet.",
                       [{"field": "members", "message": f"No active account for {e}."} for e in missing])
    return found


@route("GET", "/workspaces", query=ListQ, tags=["workspaces"], summary="Workspaces I belong to")
def list_workspaces(ctx: Ctx):
    st = ctx.query.status
    cond = {"all": "", "active": " AND w.status='active' AND w.is_draft=0", "draft": " AND w.status='active' AND w.is_draft=1",
            "archived": " AND w.status='archived'"}[st]
    rows = db.all("SELECT w.*, m.role AS m_role, m.function AS m_function, m.last_opened_at FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id "
                  "WHERE m.user_id=:u" + cond + " ORDER BY COALESCE(m.last_opened_at, w.updated_at) DESC", {"u": ctx.user.id})
    c = db.one("SELECT COUNT(*) AS total, SUM(CASE WHEN w.status='active' AND w.is_draft=0 THEN 1 ELSE 0 END) AS active, "
               "SUM(CASE WHEN w.status='active' AND w.is_draft=1 THEN 1 ELSE 0 END) AS draft, SUM(CASE WHEN w.status='archived' THEN 1 ELSE 0 END) AS archived "
               "FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.user_id=:u", {"u": ctx.user.id})
    counts = {k: int(c[k] or 0) for k in ("total", "active", "draft", "archived")}
    return {"items": [_payload(r, {"role": r["m_role"], "function": r["m_function"]}) | {"last_opened_at": r["last_opened_at"]} for r in rows], "counts": counts}


@route("GET", "/activity/workspaces", query=ActivityQ, tags=["workspaces"], summary="Recent events across the workspaces I belong to")
def my_workspace_activity(ctx: Ctx):
    ids = [r["workspace_id"] for r in db.all("SELECT workspace_id FROM workspace_members WHERE user_id=:u", {"u": ctx.user.id})]
    if not ids:
        return {"items": []}
    names = {r["id"]: r["name"] for r in db.all(f"SELECT id, name FROM workspaces WHERE id IN ({', '.join(f':w{i}' for i in range(len(ids)))})",
                                                 {f"w{i}": v for i, v in enumerate(ids)})}
    rows = db.all(f"SELECT a.ts, a.action, a.actor_email, a.entity_id, a.detail, u.full_name AS actor_name FROM audit_logs a "
                  f"LEFT JOIN users u ON lower(u.email)=lower(a.actor_email) WHERE a.entity_type='workspace' AND a.entity_id IN "
                  f"({', '.join(f':w{i}' for i in range(len(ids)))}) ORDER BY a.seq DESC LIMIT :lim",
                  {**{f"w{i}": v for i, v in enumerate(ids)}, "lim": ctx.query.limit})
    return {"items": [{"ts": r["ts"], "action": r["action"], "workspace_id": r["entity_id"], "workspace_name": names.get(r["entity_id"]),
                       "actor_name": r["actor_name"] or r["actor_email"], "actor_email": r["actor_email"], "detail": loads(r["detail"], {})} for r in rows]}


@route("POST", "/workspaces", body=WorkspaceIn, status=201, tags=["workspaces"], summary="Create a workspace (you become its owner)")
def create_workspace(ctx: Ctx):
    b = ctx.body
    ids = list(dict.fromkeys(a.strip() for a in b.area_ids))
    if not ids and not b.draft:
        raise ApiError(422, "validation_error", "Choose at least one area, or save the workspace as a draft.", [{"field": "area_ids", "message": "Choose at least one area."}])
    if b.scope_mode == "single" and len(ids) > 1:
        raise ApiError(422, "validation_error", "A single-region workspace covers exactly one area.", [{"field": "area_ids", "message": "Choose one area, or switch to multi-region."}])
    if any(a.startswith("coord:") for a in ids):
        raise ApiError(422, "validation_error", "Choose administrative areas, not coordinates.", [{"field": "area_ids", "message": "Coordinates have no boundary."}])
    _validate_period(b.season_kind, b.season_year, b.period_start, b.period_end)
    if db.one("SELECT w.id FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.user_id=:u AND m.role='owner' AND lower(w.name)=:n AND w.status='active'",
              {"u": ctx.user.id, "n": b.name.strip().lower()}):
        raise ApiError(409, "duplicate_name", "You already have an active workspace with this name.", [{"field": "name", "message": "Choose a different name."}])
    areas = [_geo_call(geo.get_area, a, with_geometry=False) for a in ids]           # resolves and caches each boundary
    members = _resolve_members(ctx, b.members)
    wid, t = new_id("wsp"), now_iso()
    with db.transaction():
        db.insert("workspaces", {"id": wid, "organisation_id": ctx.user.organisation_id, "name": b.name.strip(), "description": (b.description or "").strip() or None,
                                 "purpose": (b.purpose or "").strip() or None, "icon": b.icon, "scope_mode": b.scope_mode, "season_kind": b.season_kind,
                                 "season_year": b.season_year, "period_start": b.period_start.isoformat() if b.period_start else None,
                                 "period_end": b.period_end.isoformat() if b.period_end else None, "status": "active", "map_state": "{}", "preferences": "{}",
                                 "created_by": ctx.user.id, "updated_by": ctx.user.id, "created_at": t, "updated_at": t, "archived_at": None,
                                 "is_draft": 1 if not ids else 0, "study_region": (b.study_region or "").strip() or None,
                                 "focus_lon": b.focus_lon if b.focus_lat is not None else None, "focus_lat": b.focus_lat if b.focus_lon is not None else None})
        db.insert("workspace_members", {"workspace_id": wid, "user_id": ctx.user.id, "role": "owner", "function": b.function, "added_by": ctx.user.id,
                                        "added_at": t, "last_opened_at": t})
        for a in areas:
            db.insert("workspace_geographies", {"workspace_id": wid, "area_id": a["id"], "added_by": ctx.user.id, "added_at": t})
        for u, role in members:
            db.insert("workspace_members", {"workspace_id": wid, "user_id": u["id"], "role": role, "function": None, "added_by": ctx.user.id, "added_at": t, "last_opened_at": None})
    audit.record("workspace.created", "workspace", actor=ctx.user, entity_type="workspace", entity_id=wid, ip=ctx.ip,
                 detail={"name": b.name.strip(), "areas": [a["id"] for a in areas], "members": [u["email"] for u, _ in members], "draft": not ids})
    w, m = _membership(ctx, wid)
    return _payload(w, m, detail=True)


@route("GET", "/workspaces/{wid}", tags=["workspaces"], summary="Workspace details")
def get_workspace(ctx: Ctx):
    w, m = _membership(ctx, ctx.path["wid"])
    return _payload(w, m, detail=True)


@route("POST", "/workspaces/{wid}/open", tags=["workspaces"], summary="Mark a workspace as the one I am working in")
def open_workspace(ctx: Ctx):
    w, m = _membership(ctx, ctx.path["wid"])
    from ..util import now
    db.execute("UPDATE workspace_members SET last_opened_at=:t WHERE workspace_id=:w AND user_id=:u",
               {"t": now().isoformat(timespec="microseconds"), "w": w["id"], "u": ctx.user.id})
    return {"ok": True}


@route("POST", "/workspaces/{wid}/activate", tags=["workspaces"], summary="Finish a draft workspace once its geography is chosen")
def activate_workspace(ctx: Ctx):
    w, m = _membership(ctx, ctx.path["wid"])
    _require(m, MANAGE, "complete this workspace")
    if not w.get("is_draft"):
        return _payload(w, m, detail=True)
    if not db.scalar("SELECT COUNT(*) AS n FROM workspace_geographies WHERE workspace_id=:w", {"w": w["id"]}):
        raise ApiError(422, "no_geography", "Choose at least one area before completing the workspace.")
    db.execute("UPDATE workspaces SET is_draft=0, updated_at=:t, updated_by=:u WHERE id=:id", {"t": now_iso(), "u": ctx.user.id, "id": w["id"]})
    audit.record("workspace.activated", "workspace", actor=ctx.user, entity_type="workspace", entity_id=w["id"], ip=ctx.ip, detail={"name": w["name"]})
    w, m = _membership(ctx, w["id"])
    return _payload(w, m, detail=True)


@route("PATCH", "/workspaces/{wid}", body=WorkspacePatch, tags=["workspaces"], summary="Rename or edit a workspace")
def patch_workspace(ctx: Ctx):
    w, m = _membership(ctx, ctx.path["wid"])
    _require(m, MANAGE, "edit workspace settings")
    b = ctx.body
    changes = {k: v for k, v in b.model_dump(exclude_unset=True).items()}
    if not changes:
        return _payload(w, m, detail=True)
    if "scope_mode" in changes and changes["scope_mode"] == "single":
        n = db.scalar("SELECT COUNT(*) AS n FROM workspace_geographies WHERE workspace_id=:w", {"w": w["id"]})
        if n > 1:
            raise ApiError(422, "validation_error", "Remove extra areas before switching to a single-region workspace.")
    start = changes.get("period_start", w["period_start"])
    end = changes.get("period_end", w["period_end"])
    _validate_period(changes.get("season_kind", w["season_kind"]), None, date.fromisoformat(str(start)) if start else None, date.fromisoformat(str(end)) if end else None)
    row = {}
    for k, v in changes.items():
        if k == "preferences":
            row[k] = dumps(v or {})
        elif k in ("period_start", "period_end"):
            row[k] = v.isoformat() if v else None
        elif isinstance(v, str):
            row[k] = v.strip() or None
        else:
            row[k] = v
    if "name" in row and not row["name"]:
        raise ApiError(422, "validation_error", "Name cannot be empty.")
    row.update({"updated_at": now_iso(), "updated_by": ctx.user.id, "id": w["id"]})
    db.execute(f"UPDATE workspaces SET {', '.join(f'{k}=:{k}' for k in row if k != 'id')} WHERE id=:id", row)
    audit.record("workspace.updated", "workspace", actor=ctx.user, entity_type="workspace", entity_id=w["id"], ip=ctx.ip,
                 detail={k: (v if k != "preferences" else "…") for k, v in changes.items() if k not in ("period_start", "period_end")})
    w, m = _membership(ctx, w["id"])
    return _payload(w, m, detail=True)


@route("PUT", "/workspaces/{wid}/map-state", body=MapStateIn, tags=["workspaces"], summary="Save the camera and selection for this workspace")
def save_map_state(ctx: Ctx):
    w, m = _membership(ctx, ctx.path["wid"])
    _require(m, EDIT_MAP, "save the map view")
    st = {"camera": {k: float(v) for k, v in ctx.body.camera.items() if k in ("lon", "lat", "height", "heading", "pitch", "roll") and isinstance(v, (int, float))},
          "selected_area_id": ctx.body.selected_area_id, "saved_at": now_iso(), "saved_by": ctx.user.id}
    db.execute("UPDATE workspaces SET map_state=:s WHERE id=:id", {"s": dumps(st), "id": w["id"]})
    return {"ok": True, "map_state": st}


@route("POST", "/workspaces/{wid}/archive", tags=["workspaces"], summary="Archive a workspace")
def archive_workspace(ctx: Ctx):
    w, m = _membership(ctx, ctx.path["wid"])
    _require(m, MANAGE, "archive this workspace")
    db.execute("UPDATE workspaces SET status='archived', archived_at=:t, updated_at=:t, updated_by=:u WHERE id=:id", {"t": now_iso(), "u": ctx.user.id, "id": w["id"]})
    audit.record("workspace.archived", "workspace", actor=ctx.user, entity_type="workspace", entity_id=w["id"], ip=ctx.ip)
    return {"ok": True}


@route("POST", "/workspaces/{wid}/restore", tags=["workspaces"], summary="Restore an archived workspace")
def restore_workspace(ctx: Ctx):
    w, m = _membership(ctx, ctx.path["wid"])
    _require(m, MANAGE, "restore this workspace")
    db.execute("UPDATE workspaces SET status='active', archived_at=NULL, updated_at=:t, updated_by=:u WHERE id=:id", {"t": now_iso(), "u": ctx.user.id, "id": w["id"]})
    audit.record("workspace.restored", "workspace", actor=ctx.user, entity_type="workspace", entity_id=w["id"], ip=ctx.ip)
    return {"ok": True}


@route("DELETE", "/workspaces/{wid}", tags=["workspaces"], summary="Delete a workspace (owner only; drafts, or archived workspaces)")
def delete_workspace(ctx: Ctx):
    w, m = _membership(ctx, ctx.path["wid"])
    _require(m, {"owner"}, "delete this workspace")
    if w["status"] != "archived" and not w.get("is_draft"):
        raise ApiError(409, "not_archived", "Archive the workspace before deleting it.")
    from ..services import geodata
    with db.transaction():
        for t in ("processing_jobs", "processing_presets", "aois", "geo_datasets", "workspace_geographies", "workspace_members"):
            db.execute(f"DELETE FROM {t} WHERE workspace_id=:w", {"w": w["id"]})
        db.execute("DELETE FROM workspaces WHERE id=:w", {"w": w["id"]})
    geodata.remove_workspace_files(w["id"])
    audit.record("workspace.deleted", "workspace", actor=ctx.user, entity_type="workspace", entity_id=w["id"], ip=ctx.ip, detail={"name": w["name"]})
    return {"ok": True}


@route("POST", "/workspaces/{wid}/duplicate", status=201, tags=["workspaces"], summary="Copy a workspace's configuration (areas, season, preferences)")
def duplicate_workspace(ctx: Ctx):
    w, m = _membership(ctx, ctx.path["wid"])
    _require(m, EDIT_MAP, "duplicate this workspace")
    base = f"{w['name']} (copy)"
    name, n = base, 2
    while db.one("SELECT w.id FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.user_id=:u AND lower(w.name)=:n",
                 {"u": ctx.user.id, "n": name.lower()}):
        name, n = f"{base} {n}", n + 1
    nid, t = new_id("wsp"), now_iso()
    with db.transaction():
        db.insert("workspaces", {**{k: w[k] for k in ("organisation_id", "description", "purpose", "icon", "scope_mode", "season_kind", "season_year",
                                                       "period_start", "period_end", "map_state", "preferences", "is_draft")},
                                 "id": nid, "name": name[:80], "status": "active", "created_by": ctx.user.id, "updated_by": ctx.user.id,
                                 "created_at": t, "updated_at": t, "archived_at": None})
        db.insert("workspace_members", {"workspace_id": nid, "user_id": ctx.user.id, "role": "owner", "function": m["function"], "added_by": ctx.user.id,
                                        "added_at": t, "last_opened_at": t})
        for g in db.all("SELECT area_id FROM workspace_geographies WHERE workspace_id=:w", {"w": w["id"]}):
            db.insert("workspace_geographies", {"workspace_id": nid, "area_id": g["area_id"], "added_by": ctx.user.id, "added_at": t})
    audit.record("workspace.duplicated", "workspace", actor=ctx.user, entity_type="workspace", entity_id=nid, ip=ctx.ip, detail={"from": w["id"]})
    w2, m2 = _membership(ctx, nid)
    return _payload(w2, m2, detail=True)


@route("POST", "/workspaces/{wid}/geographies", body=GeographyIn, status=201, tags=["workspaces"], summary="Add an area to the workspace")
def add_geography(ctx: Ctx):
    w, m = _membership(ctx, ctx.path["wid"])
    _require(m, MANAGE, "change the workspace's geography")
    if ctx.body.area_id.startswith("coord:"):
        raise ApiError(422, "validation_error", "Choose an administrative area, not coordinates.")
    n = db.scalar("SELECT COUNT(*) AS n FROM workspace_geographies WHERE workspace_id=:w", {"w": w["id"]})
    if w["scope_mode"] == "single" and n >= 1:
        raise ApiError(409, "single_region", "This is a single-region workspace. Switch it to multi-region to add more areas.")
    if n >= 25:
        raise ApiError(409, "too_many", "A workspace can cover up to 25 areas.")
    a = _geo_call(geo.get_area, ctx.body.area_id, with_geometry=False)
    if db.one("SELECT 1 AS x FROM workspace_geographies WHERE workspace_id=:w AND area_id=:a", {"w": w["id"], "a": a["id"]}):
        raise ApiError(409, "exists", f"{a['name']} is already part of this workspace.")
    db.insert("workspace_geographies", {"workspace_id": w["id"], "area_id": a["id"], "added_by": ctx.user.id, "added_at": now_iso()})
    audit.record("workspace.geography_added", "workspace", actor=ctx.user, entity_type="workspace", entity_id=w["id"], ip=ctx.ip, detail={"area": a["id"], "name": a["name"]})
    return {"ok": True, "area": a}


@route("DELETE", "/workspaces/{wid}/geographies/{area_id}", tags=["workspaces"], summary="Remove an area from the workspace")
def remove_geography(ctx: Ctx):
    w, m = _membership(ctx, ctx.path["wid"])
    _require(m, MANAGE, "change the workspace's geography")
    n = db.scalar("SELECT COUNT(*) AS n FROM workspace_geographies WHERE workspace_id=:w", {"w": w["id"]})
    if n <= 1 and not w.get("is_draft"):
        raise ApiError(409, "last_area", "A workspace needs at least one area.")
    db.execute("DELETE FROM workspace_geographies WHERE workspace_id=:w AND area_id=:a", {"w": w["id"], "a": ctx.path["area_id"]})
    audit.record("workspace.geography_removed", "workspace", actor=ctx.user, entity_type="workspace", entity_id=w["id"], ip=ctx.ip, detail={"area": ctx.path["area_id"]})
    return {"ok": True}


@route("GET", "/workspaces/{wid}/members", tags=["workspaces"], summary="Workspace members")
def list_members(ctx: Ctx):
    w, _ = _membership(ctx, ctx.path["wid"])
    return {"items": _members(w["id"])}


@route("POST", "/workspaces/{wid}/members", body=MemberIn, status=201, tags=["workspaces"], summary="Add a member")
def add_member(ctx: Ctx):
    w, m = _membership(ctx, ctx.path["wid"])
    _require(m, MANAGE, "add members")
    if ctx.body.role == "admin" and m["role"] != "owner":
        raise ApiError(403, "forbidden", "Only the owner can add workspace administrators.")
    (u, role), = _resolve_members(ctx, [ctx.body]) or [(None, None)]
    if not u:
        raise ApiError(422, "validation_error", "You are already a member of this workspace.")
    if db.one("SELECT 1 AS x FROM workspace_members WHERE workspace_id=:w AND user_id=:u", {"w": w["id"], "u": u["id"]}):
        raise ApiError(409, "exists", f"{u['full_name']} is already a member.")
    db.insert("workspace_members", {"workspace_id": w["id"], "user_id": u["id"], "role": role, "function": None, "added_by": ctx.user.id, "added_at": now_iso(), "last_opened_at": None})
    audit.record("workspace.member_added", "workspace", actor=ctx.user, entity_type="workspace", entity_id=w["id"], ip=ctx.ip, detail={"email": u["email"], "role": role})
    return {"items": _members(w["id"])}


@route("PATCH", "/workspaces/{wid}/members/{uid}", body=MemberPatch, tags=["workspaces"], summary="Change a member's role")
def patch_member(ctx: Ctx):
    w, m = _membership(ctx, ctx.path["wid"])
    _require(m, MANAGE, "change member roles")
    target = db.one("SELECT * FROM workspace_members WHERE workspace_id=:w AND user_id=:u", {"w": w["id"], "u": ctx.path["uid"]})
    if not target:
        raise ApiError(404, "not_found", "Member not found.")
    if target["role"] == "owner":
        raise ApiError(409, "owner", "The owner's role cannot be changed.")
    if (ctx.body.role == "admin" or target["role"] == "admin") and m["role"] != "owner":
        raise ApiError(403, "forbidden", "Only the owner can grant or remove the administrator role.")
    db.execute("UPDATE workspace_members SET role=:r WHERE workspace_id=:w AND user_id=:u", {"r": ctx.body.role, "w": w["id"], "u": target["user_id"]})
    audit.record("workspace.member_role_changed", "workspace", actor=ctx.user, entity_type="workspace", entity_id=w["id"], ip=ctx.ip,
                 detail={"user": target["user_id"], "from": target["role"], "to": ctx.body.role})
    return {"items": _members(w["id"])}


@route("DELETE", "/workspaces/{wid}/members/{uid}", tags=["workspaces"], summary="Remove a member (or leave the workspace)")
def remove_member(ctx: Ctx):
    w, m = _membership(ctx, ctx.path["wid"])
    uid = ctx.path["uid"]
    target = db.one("SELECT * FROM workspace_members WHERE workspace_id=:w AND user_id=:u", {"w": w["id"], "u": uid})
    if not target:
        raise ApiError(404, "not_found", "Member not found.")
    if target["role"] == "owner":
        raise ApiError(409, "owner", "The owner cannot be removed. Delete or archive the workspace instead.")
    if uid != ctx.user.id:
        _require(m, MANAGE, "remove members")
        if target["role"] == "admin" and m["role"] != "owner":
            raise ApiError(403, "forbidden", "Only the owner can remove an administrator.")
    db.execute("DELETE FROM workspace_members WHERE workspace_id=:w AND user_id=:u", {"w": w["id"], "u": uid})
    audit.record("workspace.member_removed", "workspace", actor=ctx.user, entity_type="workspace", entity_id=w["id"], ip=ctx.ip, detail={"user": uid})
    return {"ok": True}


@route("GET", "/workspaces/{wid}/activity", tags=["workspaces"], summary="Recent activity in this workspace")
def workspace_activity(ctx: Ctx):
    w, _ = _membership(ctx, ctx.path["wid"])
    rows = db.all("SELECT ts, action, actor_email, detail FROM audit_logs WHERE entity_type='workspace' AND entity_id=:w ORDER BY seq DESC LIMIT 50", {"w": w["id"]})
    return {"items": [{**r, "detail": loads(r["detail"], {})} for r in rows]}
