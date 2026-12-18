"""Geography, reference data, parcels, cases, notifications and global search — all jurisdiction-scoped."""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

from .. import audit
from ..config import settings
from ..db import db, loads
from ..http import ApiError, Ctx, Page, paged, route
from ..rbac import scope_clause
from ..services.widgets import GEO_JOIN
from ..util import now_iso


@route("GET", "/meta", auth=False, tags=["meta"], summary="Application metadata (public)")
def meta(ctx: Ctx):
    return {"name": "FasalVerify AI", "tagline": "Where Satellite Intelligence Meets Ground Reality.", "version": "1.0.0-phase1",
            "demo_data": bool(db.scalar("SELECT COUNT(*) AS n FROM parcels WHERE is_demo=1")),
            "allow_signup": settings.allow_signup}


@route("GET", "/reference", tags=["geography"], summary="Seasons and crops")
def reference(ctx: Ctx):
    return {"seasons": db.all("SELECT * FROM seasons ORDER BY start_date DESC"), "crops": db.all("SELECT * FROM crops ORDER BY in_model_scope DESC, name")}


@route("GET", "/geography", perm="geo.view", tags=["geography"], summary="Geography tree limited to the user's jurisdiction")
def geography(ctx: Ctx):
    vs = ctx.user.village_scope()
    allowed = None if vs is None else set(vs)
    vills = [v for v in db.all("SELECT code, taluka_code, name, name_mr, lat, lon FROM villages ORDER BY name") if allowed is None or v["code"] in allowed]
    tks = {v["taluka_code"] for v in vills}
    talukas = [t for t in db.all("SELECT code, district_code, name, name_mr, lat, lon FROM talukas ORDER BY name") if t["code"] in tks]
    dks = {t["district_code"] for t in talukas}
    districts = [d for d in db.all("SELECT code, state_code, name, name_mr, lat, lon FROM districts ORDER BY name") if d["code"] in dks]
    state = db.one("SELECT * FROM states WHERE code='MH'")
    return {"state": state, "districts": districts, "talukas": talukas, "villages": vills, "restricted": vs is not None}


# ------------------------------------------------------------------ parcels
class ParcelQuery(Page):
    season: Optional[str] = None
    q: Optional[str] = None
    district: Optional[str] = None
    taluka: Optional[str] = None
    village: Optional[str] = None
    outcome: Optional[str] = None
    crop: Optional[str] = None
    has_dcs: Optional[Literal["0", "1"]] = None
    sort: Optional[Literal["code", "area", "confidence"]] = "code"


def _season(ctx, s):
    return s or ctx.user.preferences.get("season") or db.scalar("SELECT code FROM seasons WHERE is_current=1")


@route("GET", "/parcels", perm="geo.view", query=ParcelQuery, tags=["parcels"], summary="Search parcels")
def parcels(ctx: Ctx):
    q = ctx.query
    size, off = q.bounds()
    params = {"s": _season(ctx, q.season)}
    where = [scope_clause(ctx.user, "v.code", params)]
    if q.q:
        where.append("lower(pa.parcel_code) LIKE :q"); params["q"] = f"%{q.q.lower()}%"
    if q.village:
        where.append("v.code=:vil"); params["vil"] = q.village
    elif q.taluka:
        where.append("v.taluka_code=:tk"); params["tk"] = q.taluka
    elif q.district:
        where.append("t.district_code=:dist"); params["dist"] = q.district
    if q.outcome:
        where.append("cp.outcome=:o"); params["o"] = q.outcome
    if q.crop:
        where.append("r.declared_crop=:crop"); params["crop"] = q.crop
    if q.has_dcs == "1":
        where.append("r.id IS NOT NULL")
    elif q.has_dcs == "0":
        where.append("r.id IS NULL")
    w = " AND ".join(where)
    base = f"""FROM parcels pa {GEO_JOIN} JOIN districts d ON d.code=t.district_code
        LEFT JOIN dcs_records r ON r.parcel_id=pa.id AND r.season_code=:s
        LEFT JOIN crop_predictions cp ON cp.parcel_id=pa.id AND cp.season_code=:s WHERE {w}"""
    total = db.scalar(f"SELECT COUNT(*) AS n {base}", params)
    order = {"code": "pa.parcel_code", "area": "pa.area_ha DESC", "confidence": "cp.confidence DESC"}[q.sort or "code"]
    params.update({"lim": size, "off": off})
    rows = db.all(f"""SELECT pa.id, pa.parcel_code, pa.area_ha, pa.eligibility, pa.is_demo, v.name AS village, t.name AS taluka, d.name AS district,
        r.declared_crop, cp.predicted_crop, cp.confidence, cp.quality_factor, cp.outcome {base} ORDER BY {order} LIMIT :lim OFFSET :off""", params)
    return {**paged(rows, total, q.page, size), "season": params["s"]}


@route("GET", "/parcels/{pid}", perm="geo.view", tags=["parcels"], summary="Parcel detail with boundary, declarations, assessments and cases")
def parcel(ctx: Ctx):
    params = {"id": ctx.path["pid"]}
    w = scope_clause(ctx.user, "v.code", params)
    p = db.one(f"""SELECT pa.*, v.name AS village, t.name AS taluka, d.name AS district, v.code AS village_code, t.code AS taluka_code, d.code AS district_code
        FROM parcels pa {GEO_JOIN} JOIN districts d ON d.code=t.district_code WHERE pa.id=:id AND {w}""", params)
    if not p:
        raise ApiError(404, "not_found", "Parcel not found or outside your jurisdiction.")
    b = db.one("SELECT geojson, source, valid_from FROM parcel_boundaries WHERE parcel_id=:id AND valid_to IS NULL", {"id": p["id"]})
    p["boundary"] = {"geometry": loads(b["geojson"]), "source": b["source"], "valid_from": b["valid_from"]} if b else None
    p["dcs_records"] = db.all("SELECT r.*, s.name AS season_name FROM dcs_records r JOIN seasons s ON s.code=r.season_code WHERE parcel_id=:id ORDER BY s.start_date DESC", {"id": p["id"]})
    preds = db.all("SELECT cp.*, m.name AS model_name, m.version AS model_version, m.validation_status FROM crop_predictions cp JOIN model_versions m ON m.id=cp.model_version_id WHERE parcel_id=:id ORDER BY season_code DESC", {"id": p["id"]})
    for x in preds:
        x["class_probs"] = loads(x["class_probs"], {})
    p["assessments"] = preds
    p["cases"] = db.all("SELECT id, case_ref, season_code, priority, status, risk_score, created_at, updated_at FROM verification_cases WHERE parcel_id=:id ORDER BY created_at DESC", {"id": p["id"]})
    p["field_assignments"] = db.all("SELECT fa.status, fa.due_at, fa.is_qa_sample, u.full_name AS assignee FROM field_assignments fa JOIN users u ON u.id=fa.assignee_id WHERE fa.parcel_id=:id", {"id": p["id"]})
    audit.record("data.parcel_viewed", "data", actor=ctx.user, entity_type="parcel", entity_id=p["id"], ip=ctx.ip)
    return p


# ------------------------------------------------------------------ cases
class CaseQuery(Page):
    season: Optional[str] = None
    status: Optional[str] = None          # open | closed | <exact status>
    priority: Optional[Literal["high", "medium", "low"]] = None
    district: Optional[str] = None
    taluka: Optional[str] = None
    village: Optional[str] = None
    crop: Optional[str] = None
    assignee: Optional[str] = None
    min_conf: Optional[float] = Field(default=None, ge=0, le=1)
    max_conf: Optional[float] = Field(default=None, ge=0, le=1)
    date_from: Optional[str] = None
    date_to: Optional[str] = None
    q: Optional[str] = None
    sort: Optional[Literal["priority", "updated", "created", "confidence"]] = "priority"


@route("GET", "/cases", perm="cases.view", query=CaseQuery, tags=["cases"], summary="Verification cases")
def cases(ctx: Ctx):
    q = ctx.query
    size, off = q.bounds()
    params = {"s": _season(ctx, q.season)}
    where = ["c.season_code=:s", scope_clause(ctx.user, "v.code", params)]
    if q.status == "open":
        where.append("c.status IN ('generated','pending_approval','assigned','in_field','submitted')")
    elif q.status == "closed":
        where.append("c.status LIKE 'closed%'")
    elif q.status:
        where.append("c.status=:st"); params["st"] = q.status
    if q.priority:
        where.append("c.priority=:pr"); params["pr"] = q.priority
    if q.village:
        where.append("v.code=:vil"); params["vil"] = q.village
    elif q.taluka:
        where.append("v.taluka_code=:tk"); params["tk"] = q.taluka
    elif q.district:
        where.append("t.district_code=:dist"); params["dist"] = q.district
    if q.crop:
        where.append("(r.declared_crop=:crop OR cp.predicted_crop=:crop)"); params["crop"] = q.crop
    if q.assignee == "me":
        where.append("c.assigned_to=:me"); params["me"] = ctx.user.id
    elif q.assignee == "unassigned":
        where.append("c.assigned_to IS NULL")
    elif q.assignee:
        where.append("c.assigned_to=:as"); params["as"] = q.assignee
    if q.min_conf is not None:
        where.append("cp.confidence>=:mn"); params["mn"] = q.min_conf
    if q.max_conf is not None:
        where.append("cp.confidence<=:mx"); params["mx"] = q.max_conf
    if q.date_from:
        where.append("c.created_at>=:df"); params["df"] = q.date_from
    if q.date_to:
        where.append("c.created_at<=:dt"); params["dt"] = q.date_to + "T23:59:59"
    if q.q:
        where.append("(lower(c.case_ref) LIKE :q OR lower(pa.parcel_code) LIKE :q)"); params["q"] = f"%{q.q.lower()}%"
    if "talathi" in ctx.user.roles and not ctx.user.can("cases.decide"):
        where.append("c.assigned_to=:self"); params["self"] = ctx.user.id
    w = " AND ".join(where)
    base = f"""FROM verification_cases c JOIN parcels pa ON pa.id=c.parcel_id {GEO_JOIN} JOIN districts d ON d.code=t.district_code
        LEFT JOIN dcs_records r ON r.id=c.dcs_record_id LEFT JOIN crop_predictions cp ON cp.id=c.prediction_id LEFT JOIN users u ON u.id=c.assigned_to WHERE {w}"""
    total = db.scalar(f"SELECT COUNT(*) AS n {base}", params)
    order = {"priority": "CASE c.priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, c.risk_score DESC", "updated": "c.updated_at DESC",
             "created": "c.created_at DESC", "confidence": "cp.confidence DESC"}[q.sort or "priority"]
    params.update({"lim": size, "off": off})
    rows = db.all(f"""SELECT c.id, c.case_ref, c.priority, c.status, c.risk_score, c.created_at, c.updated_at, c.is_demo, pa.id AS parcel_id, pa.parcel_code,
        v.name AS village, t.name AS taluka, d.name AS district, r.declared_crop, cp.predicted_crop, cp.confidence, u.full_name AS assignee {base}
        ORDER BY {order} LIMIT :lim OFFSET :off""", params)
    statuses = db.all(f"SELECT c.status, COUNT(*) AS n FROM verification_cases c JOIN parcels pa ON pa.id=c.parcel_id {GEO_JOIN} WHERE c.season_code=:s AND {scope_clause(ctx.user, 'v.code', {**params})} GROUP BY c.status", params)
    officers = db.all("SELECT DISTINCT u.id, u.full_name FROM verification_cases c JOIN users u ON u.id=c.assigned_to ORDER BY u.full_name")
    return {**paged(rows, total, q.page, size), "season": params["s"], "status_counts": {r["status"]: r["n"] for r in statuses}, "officers": officers}


# ------------------------------------------------------------------ notifications
class NotifQuery(BaseModel):
    unread: Optional[Literal["0", "1"]] = None


class NotifPatch(BaseModel):
    read: bool


@route("GET", "/notifications", query=NotifQuery, tags=["notifications"], summary="Own notifications")
def notifications(ctx: Ctx):
    where = "user_id=:u" + (" AND read_at IS NULL" if ctx.query.unread == "1" else "")
    items = db.all(f"SELECT * FROM notifications WHERE {where} ORDER BY created_at DESC LIMIT 100", {"u": ctx.user.id})
    unread = db.scalar("SELECT COUNT(*) AS n FROM notifications WHERE user_id=:u AND read_at IS NULL", {"u": ctx.user.id})
    return {"items": items, "unread": unread}


@route("PATCH", "/notifications/{nid}", body=NotifPatch, tags=["notifications"], summary="Mark read or unread")
def notif_patch(ctx: Ctx):
    n = db.execute("UPDATE notifications SET read_at=:r WHERE id=:id AND user_id=:u",
                   {"r": now_iso() if ctx.body.read else None, "id": ctx.path["nid"], "u": ctx.user.id})
    if getattr(n, "rowcount", 1) == 0:
        raise ApiError(404, "not_found", "Notification not found.")
    return {"ok": True}


@route("POST", "/notifications/mark-all-read", tags=["notifications"], summary="Mark every notification read")
def notif_all(ctx: Ctx):
    db.execute("UPDATE notifications SET read_at=:r WHERE user_id=:u AND read_at IS NULL", {"r": now_iso(), "u": ctx.user.id})
    return {"ok": True}


# ------------------------------------------------------------------ search
class SearchQuery(BaseModel):
    q: str = Field(min_length=1, max_length=80)


@route("GET", "/search", query=SearchQuery, tags=["search"], summary="Global search across permitted records")
def search(ctx: Ctx):
    term = ctx.query.q.strip().lower()
    like = f"%{term}%"
    out = []
    p = ctx.user
    if p.can("geo.view"):
        params = {"q": like}
        w = scope_clause(p, "v.code", params)
        for r in db.all(f"SELECT pa.id, pa.parcel_code, v.name AS village FROM parcels pa {GEO_JOIN} WHERE lower(pa.parcel_code) LIKE :q AND {w} ORDER BY pa.parcel_code LIMIT 6", params):
            out.append({"type": "parcel", "id": r["id"], "title": r["parcel_code"], "subtitle": r["village"], "link": f"/geo/parcels?parcel={r['id']}"})
        vs = p.village_scope()
        allowed = None if vs is None else set(vs)
        for r in db.all("SELECT v.code, v.name, t.name AS taluka FROM villages v JOIN talukas t ON t.code=v.taluka_code WHERE lower(v.name) LIKE :q OR lower(v.code) LIKE :q LIMIT 20", {"q": like}):
            if allowed is None or r["code"] in allowed:
                out.append({"type": "village", "id": r["code"], "title": r["name"], "subtitle": f"Village · {r['taluka']}", "link": f"/geo/parcels?village={r['code']}"})
        for r in db.all("SELECT t.code, t.name, d.name AS district FROM talukas t JOIN districts d ON d.code=t.district_code WHERE lower(t.name) LIKE :q", {"q": like}):
            if allowed is None or any(v.startswith(r["code"] + "-") for v in allowed):
                out.append({"type": "taluka", "id": r["code"], "title": r["name"], "subtitle": f"Taluka · {r['district']}", "link": f"/geo/parcels?taluka={r['code']}"})
        for r in db.all("SELECT code, name FROM districts WHERE lower(name) LIKE :q", {"q": like}):
            if allowed is None or any(v.startswith(r["code"] + "-") for v in allowed):
                out.append({"type": "district", "id": r["code"], "title": r["name"], "subtitle": "District", "link": f"/geo/parcels?district={r['code']}"})
    if p.can("cases.view"):
        params = {"q": like}
        w = scope_clause(p, "v.code", params)
        for r in db.all(f"SELECT c.id, c.case_ref, c.status, c.season_code FROM verification_cases c JOIN parcels pa ON pa.id=c.parcel_id {GEO_JOIN} WHERE lower(c.case_ref) LIKE :q AND {w} LIMIT 6", params):
            out.append({"type": "case", "id": r["id"], "title": r["case_ref"], "subtitle": f"Case · {r['status'].replace('_', ' ')}",
                        "link": f"/verification/cases?q={r['case_ref']}&season={r['season_code']}"})
    if p.can("users.view"):
        for r in db.all("SELECT id, full_name, email FROM users WHERE lower(full_name) LIKE :q OR lower(email) LIKE :q LIMIT 5", {"q": like}):
            out.append({"type": "user", "id": r["id"], "title": r["full_name"], "subtitle": r["email"], "link": f"/admin/users?user={r['id']}"})
    return {"items": out[:30]}
