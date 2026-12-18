"""User management, roles & permissions, audit trail, data sources and system health."""
from __future__ import annotations

import time
from typing import Literal, Optional

from pydantic import BaseModel, Field

from .. import audit
from ..config import settings
from ..db import db, dumps, loads
from ..http import ApiError, Ctx, Page, paged, route
from ..rbac import LEVELS
from ..services import auth_service as S
from ..util import now_iso

STARTED = time.time()


class UserQuery(Page):
    q: Optional[str] = None
    role: Optional[str] = None
    status: Optional[Literal["invited", "active", "deactivated"]] = None
    district: Optional[str] = None


class JurisdictionIn(BaseModel):
    level: Literal["state", "district", "taluka", "village"]
    code: str


class InviteIn(BaseModel):
    email: str = Field(min_length=5, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    full_name: str = Field(min_length=2, max_length=120)
    designation: Optional[str] = Field(default=None, max_length=120)
    phone: Optional[str] = Field(default=None, max_length=30)
    roles: list[str] = Field(min_length=1)
    jurisdictions: list[JurisdictionIn] = Field(min_length=1)


class UserPatch(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    designation: Optional[str] = Field(default=None, max_length=120)
    phone: Optional[str] = Field(default=None, max_length=30)
    roles: Optional[list[str]] = None
    jurisdictions: Optional[list[JurisdictionIn]] = None


class RolePermsIn(BaseModel):
    permissions: list[str]


class AuditQuery(Page):
    category: Optional[str] = None
    actor: Optional[str] = None
    q: Optional[str] = None
    date_from: Optional[str] = None
    date_to: Optional[str] = None


# ------------------------------------------------------------------ helpers
def _check_jurisdictions(ctx: Ctx, items: list[JurisdictionIn]) -> None:
    table = {"state": "states", "district": "districts", "taluka": "talukas", "village": "villages"}
    my_vs = ctx.user.village_scope()
    for j in items:
        if j.level == "state" and j.code == "*":          # "All areas": only someone with unrestricted access may grant it
            if my_vs is not None:
                raise ApiError(403, "out_of_jurisdiction", "You cannot grant access outside your own jurisdiction.")
            continue
        if not db.one(f"SELECT code FROM {table[j.level]} WHERE code=:c", {"c": j.code}):
            raise ApiError(422, "validation_error", f"Unknown {j.level} code '{j.code}'.")
        if my_vs is not None:  # cannot grant access beyond your own
            if j.level == "state" or not any(v == j.code or v.startswith(j.code + "-") for v in my_vs):
                raise ApiError(403, "out_of_jurisdiction", "You cannot grant access outside your own jurisdiction.")


def _check_roles(roles: list[str]) -> None:
    known = {r["id"] for r in db.all("SELECT id FROM roles")}
    bad = [r for r in roles if r not in known]
    if bad:
        raise ApiError(422, "validation_error", f"Unknown role(s): {', '.join(bad)}")


def _user_detail(uid: str) -> dict:
    u = db.one("SELECT id, email, full_name, designation, phone, status, mfa_enabled, failed_logins, locked_until, last_login_at, created_at, updated_at FROM users WHERE id=:id", {"id": uid})
    if not u:
        raise ApiError(404, "not_found", "User not found.")
    u["roles"] = db.all("SELECT r.id, r.name FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=:u", {"u": uid})
    js = db.all("SELECT level, code FROM user_jurisdictions WHERE user_id=:u", {"u": uid})
    for j in js:
        t = {"state": "states", "district": "districts", "taluka": "talukas", "village": "villages"}[j["level"]]
        r = db.one(f"SELECT name FROM {t} WHERE code=:c", {"c": j["code"]})
        j["name"] = r["name"] if r else j["code"]
    u["jurisdictions"] = js
    u["locked"] = bool(u["locked_until"] and u["locked_until"] > now_iso())
    return u


def _visible_user(ctx: Ctx, uid: str) -> None:
    """Officers with users.view (district scope) can only see users who share part of their jurisdiction."""
    vs = ctx.user.village_scope()
    if vs is None:
        return
    for j in db.all("SELECT level, code FROM user_jurisdictions WHERE user_id=:u", {"u": uid}):
        if j["level"] != "state" and any(v == j["code"] or v.startswith(j["code"] + "-") or j["code"].startswith(v[:6]) for v in vs):
            return
    raise ApiError(404, "not_found", "User not found.")


# ------------------------------------------------------------------ users
@route("GET", "/users", perm="users.view", query=UserQuery, tags=["users"], summary="List users")
def list_users(ctx: Ctx):
    q = ctx.query
    size, off = q.bounds()
    where, params = ["1=1"], {}
    if q.q:
        where.append("(lower(u.email) LIKE :q OR lower(u.full_name) LIKE :q OR lower(COALESCE(u.designation,'')) LIKE :q)")
        params["q"] = f"%{q.q.lower()}%"
    if q.role:
        where.append("EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id=u.id AND ur.role_id=:role)"); params["role"] = q.role
    if q.status:
        where.append("u.status=:st"); params["st"] = q.status
    if q.district:
        where.append("EXISTS (SELECT 1 FROM user_jurisdictions j WHERE j.user_id=u.id AND (j.code=:dist OR j.code LIKE :distp))")
        params.update({"dist": q.district, "distp": q.district + "-%"})
    vs = ctx.user.village_scope()
    if vs is not None:
        ds = {v[:6] for v in vs}
        ors = " OR ".join(f"j2.code LIKE :sc{i}" for i in range(len(ds)))
        params.update({f"sc{i}": d + "%" for i, d in enumerate(ds)})
        where.append(f"EXISTS (SELECT 1 FROM user_jurisdictions j2 WHERE j2.user_id=u.id AND ({ors or '1=0'}))")
    w = " AND ".join(where)
    total = db.scalar(f"SELECT COUNT(*) AS n FROM users u WHERE {w}", params)
    params.update({"lim": size, "off": off})
    rows = db.all(f"SELECT u.id FROM users u WHERE {w} ORDER BY u.full_name LIMIT :lim OFFSET :off", params)
    return paged([_user_detail(r["id"]) for r in rows], total, q.page, size)


@route("GET", "/users/{uid}", perm="users.view", tags=["users"], summary="User detail")
def get_user(ctx: Ctx):
    _visible_user(ctx, ctx.path["uid"])
    return _user_detail(ctx.path["uid"])


@route("GET", "/users/{uid}/access-history", perm="users.view", tags=["users"], summary="Sign-ins and audited actions for a user")
def access_history(ctx: Ctx):
    uid = ctx.path["uid"]
    _visible_user(ctx, uid)
    logins = db.all("SELECT outcome, ip, user_agent, created_at FROM login_events WHERE user_id=:u ORDER BY created_at DESC LIMIT 30", {"u": uid})
    actions = db.all("SELECT ts, action, category, entity_type, entity_id, ip FROM audit_logs WHERE actor_id=:u OR entity_id=:u ORDER BY seq DESC LIMIT 40", {"u": uid})
    sessions = db.all("SELECT ip, user_agent, created_at, last_seen_at, revoked_at FROM user_sessions WHERE user_id=:u ORDER BY created_at DESC LIMIT 10", {"u": uid})
    return {"logins": logins, "actions": actions, "sessions": sessions}


@route("POST", "/users/invite", perm="users.manage", body=InviteIn, status=201, tags=["users"], summary="Invite a user and assign roles and jurisdiction")
def invite(ctx: Ctx):
    b = ctx.body
    email = b.email.strip().lower()
    if db.one("SELECT id FROM users WHERE lower(email)=:e", {"e": email}):
        raise ApiError(409, "email_exists", "A user with this email already exists.")
    _check_roles(b.roles)
    _check_jurisdictions(ctx, b.jurisdictions)
    if "state_admin" in b.roles and "state_admin" not in ctx.user.roles:
        raise ApiError(403, "forbidden", "Only a State Administrator can grant the State Administrator role.")
    from ..util import new_id
    uid = new_id("usr")
    t = now_iso()
    with db.transaction():
        db.insert("users", {"id": uid, "organisation_id": ctx.user.organisation_id, "email": email, "full_name": b.full_name.strip(), "designation": b.designation,
                            "phone": b.phone, "password_hash": None, "status": "invited", "mfa_enabled": 0, "mfa_secret": None, "failed_logins": 0,
                            "locked_until": None, "last_login_at": None, "onboarding_completed": 0,
                            "preferences": dumps({"theme": "light", "language": "en"}), "created_at": t, "updated_at": t})
        for r in b.roles:
            db.insert("user_roles", {"user_id": uid, "role_id": r})
        for j in b.jurisdictions:
            db.insert("user_jurisdictions", {"user_id": uid, "level": j.level, "code": j.code})
    token = S.issue_token(uid, "invitation", 7 * 24 * 60)
    link = f"{settings.public_base_url}/#/accept-invite?token={token}"
    audit.record("user.invited", "user", actor=ctx.user, entity_type="user", entity_id=uid, ip=ctx.ip, detail={"email": email, "roles": b.roles})
    out = {"id": uid, "status": "invited", "email_delivery": "sent" if settings.smtp_host else "email_not_configured"}
    if not settings.smtp_host:
        out["invitation_link"] = link  # shown once to the administrator to share through an official channel
    return out


@route("POST", "/users/{uid}/resend-invitation", perm="users.manage", tags=["users"], summary="Issue a fresh invitation link")
def resend(ctx: Ctx):
    u = _user_detail(ctx.path["uid"])
    if u["status"] != "invited":
        raise ApiError(409, "not_invited", "This user has already activated their account.")
    db.execute("UPDATE auth_tokens SET used_at=:t WHERE user_id=:u AND purpose='invitation' AND used_at IS NULL", {"t": now_iso(), "u": u["id"]})
    token = S.issue_token(u["id"], "invitation", 7 * 24 * 60)
    audit.record("user.invitation_reissued", "user", actor=ctx.user, entity_type="user", entity_id=u["id"], ip=ctx.ip)
    return {"invitation_link": f"{settings.public_base_url}/#/accept-invite?token={token}" if not settings.smtp_host else None}


@route("PATCH", "/users/{uid}", perm="users.manage", body=UserPatch, tags=["users"], summary="Edit user, roles and jurisdiction")
def patch_user(ctx: Ctx):
    uid = ctx.path["uid"]
    _visible_user(ctx, uid)
    before = _user_detail(uid)
    b = ctx.body
    with db.transaction():
        fields = {k: v for k, v in {"full_name": b.full_name, "designation": b.designation, "phone": b.phone}.items() if v is not None}
        if fields:
            sets = ", ".join(f"{k}=:{k}" for k in fields)
            db.execute(f"UPDATE users SET {sets}, updated_at=:t WHERE id=:id", {**fields, "t": now_iso(), "id": uid})
        if b.roles is not None:
            if not b.roles:
                raise ApiError(422, "validation_error", "A user needs at least one role.")
            _check_roles(b.roles)
            if uid == ctx.user.id and "state_admin" in ctx.user.roles and "state_admin" not in b.roles:
                raise ApiError(409, "self_lockout", "You cannot remove your own State Administrator role.")
            if "state_admin" in b.roles and "state_admin" not in ctx.user.roles:
                raise ApiError(403, "forbidden", "Only a State Administrator can grant the State Administrator role.")
            db.execute("DELETE FROM user_roles WHERE user_id=:u", {"u": uid})
            for r in b.roles:
                db.insert("user_roles", {"user_id": uid, "role_id": r})
        if b.jurisdictions is not None:
            if not b.jurisdictions:
                raise ApiError(422, "validation_error", "A user needs at least one jurisdiction.")
            _check_jurisdictions(ctx, b.jurisdictions)
            db.execute("DELETE FROM user_jurisdictions WHERE user_id=:u", {"u": uid})
            for j in b.jurisdictions:
                db.insert("user_jurisdictions", {"user_id": uid, "level": j.level, "code": j.code})
    after = _user_detail(uid)
    audit.record("user.updated", "user", actor=ctx.user, entity_type="user", entity_id=uid, ip=ctx.ip,
                 detail={"roles": [r["id"] for r in after["roles"]], "jurisdictions": [f"{j['level']}:{j['code']}" for j in after["jurisdictions"]],
                         "roles_before": [r["id"] for r in before["roles"]]})
    if b.roles is not None or b.jurisdictions is not None:
        audit.record("permission.changed", "role", actor=ctx.user, entity_type="user", entity_id=uid, ip=ctx.ip)
    return after


@route("POST", "/users/{uid}/deactivate", perm="users.manage", tags=["users"], summary="Deactivate an account and end its sessions")
def deactivate(ctx: Ctx):
    uid = ctx.path["uid"]
    _visible_user(ctx, uid)
    if uid == ctx.user.id:
        raise ApiError(409, "self_deactivate", "You cannot deactivate your own account.")
    db.execute("UPDATE users SET status='deactivated', updated_at=:t WHERE id=:id", {"t": now_iso(), "id": uid})
    S.revoke_all_sessions(uid)
    audit.record("user.deactivated", "user", actor=ctx.user, entity_type="user", entity_id=uid, ip=ctx.ip)
    return _user_detail(uid)


@route("POST", "/users/{uid}/reactivate", perm="users.manage", tags=["users"], summary="Reactivate an account")
def reactivate(ctx: Ctx):
    uid = ctx.path["uid"]
    _visible_user(ctx, uid)
    u = db.one("SELECT password_hash FROM users WHERE id=:id", {"id": uid})
    db.execute("UPDATE users SET status=:s, updated_at=:t WHERE id=:id", {"s": "active" if u["password_hash"] else "invited", "t": now_iso(), "id": uid})
    audit.record("user.reactivated", "user", actor=ctx.user, entity_type="user", entity_id=uid, ip=ctx.ip)
    return _user_detail(uid)


@route("POST", "/users/{uid}/unlock", perm="users.manage", tags=["users"], summary="Clear a sign-in lockout")
def unlock(ctx: Ctx):
    uid = ctx.path["uid"]
    _visible_user(ctx, uid)
    db.execute("UPDATE users SET failed_logins=0, locked_until=NULL WHERE id=:id", {"id": uid})
    audit.record("user.unlocked", "user", actor=ctx.user, entity_type="user", entity_id=uid, ip=ctx.ip)
    return _user_detail(uid)


# ------------------------------------------------------------------ roles
@route("GET", "/roles", perm="users.view", tags=["roles"], summary="Roles with permissions and member counts")
def roles(ctx: Ctx):
    rows = db.all("SELECT r.*, (SELECT COUNT(*) FROM user_roles ur JOIN users u ON u.id=ur.user_id WHERE ur.role_id=r.id AND u.status<>'deactivated') AS members FROM roles r ORDER BY r.name")
    for r in rows:
        r["permissions"] = [x["permission_id"] for x in db.all("SELECT permission_id FROM role_permissions WHERE role_id=:r", {"r": r["id"]})]
    perms = db.all("SELECT * FROM permissions ORDER BY module, id")
    return {"roles": rows, "permissions": perms}


PROTECTED = {"state_admin": {"users.manage", "roles.manage", "audit.view"}}


@route("PUT", "/roles/{rid}/permissions", perm="roles.manage", body=RolePermsIn, tags=["roles"], summary="Set a role's permissions")
def set_role_perms(ctx: Ctx):
    rid = ctx.path["rid"]
    if not db.one("SELECT id FROM roles WHERE id=:r", {"r": rid}):
        raise ApiError(404, "not_found", "Role not found.")
    known = {p["id"] for p in db.all("SELECT id FROM permissions")}
    bad = [p for p in ctx.body.permissions if p not in known]
    if bad:
        raise ApiError(422, "validation_error", f"Unknown permission(s): {', '.join(bad)}")
    missing = PROTECTED.get(rid, set()) - set(ctx.body.permissions)
    if missing:
        raise ApiError(409, "protected_permission", "These permissions cannot be removed from this role, or nobody could administer the platform.",
                       sorted(missing))
    before = [x["permission_id"] for x in db.all("SELECT permission_id FROM role_permissions WHERE role_id=:r", {"r": rid})]
    with db.transaction():
        db.execute("DELETE FROM role_permissions WHERE role_id=:r", {"r": rid})
        for p in sorted(set(ctx.body.permissions)):
            db.insert("role_permissions", {"role_id": rid, "permission_id": p})
    audit.record("permission.role_changed", "role", actor=ctx.user, entity_type="role", entity_id=rid, ip=ctx.ip,
                 detail={"added": sorted(set(ctx.body.permissions) - set(before)), "removed": sorted(set(before) - set(ctx.body.permissions))})
    return {"ok": True}


# ------------------------------------------------------------------ audit
@route("GET", "/audit", perm="audit.view", query=AuditQuery, tags=["governance"], summary="Audit trail")
def audit_list(ctx: Ctx):
    q = ctx.query
    size, off = q.bounds()
    where, params = ["1=1"], {}
    if q.category:
        where.append("category=:c"); params["c"] = q.category
    if q.actor:
        where.append("lower(COALESCE(actor_email,'')) LIKE :a"); params["a"] = f"%{q.actor.lower()}%"
    if q.q:
        where.append("(action LIKE :q OR COALESCE(entity_id,'') LIKE :q OR detail LIKE :q)"); params["q"] = f"%{q.q}%"
    if q.date_from:
        where.append("ts>=:df"); params["df"] = q.date_from
    if q.date_to:
        where.append("ts<=:dt"); params["dt"] = q.date_to + "T23:59:59"
    w = " AND ".join(where)
    total = db.scalar(f"SELECT COUNT(*) AS n FROM audit_logs WHERE {w}", params)
    params.update({"lim": size, "off": off})
    rows = db.all(f"SELECT * FROM audit_logs WHERE {w} ORDER BY seq DESC LIMIT :lim OFFSET :off", params)
    for r in rows:
        r["detail"] = loads(r["detail"], {})
    cats = [r["category"] for r in db.all("SELECT DISTINCT category FROM audit_logs ORDER BY category")]
    return {**paged(rows, total, q.page, size), "categories": cats}


@route("GET", "/audit/verify", perm="audit.view", tags=["governance"], summary="Verify the audit hash chain")
def audit_verify(ctx: Ctx):
    r = audit.verify()
    audit.record("audit.chain_verified", "export", actor=ctx.user, ip=ctx.ip, detail=r)
    return r


# ------------------------------------------------------------------ data sources & health
@route("GET", "/data-sources", perm="system.view", tags=["governance"], summary="Integration registry with honest connection status")
def data_sources(ctx: Ctx):
    rows = db.all("SELECT * FROM data_sources ORDER BY kind, name")
    for r in rows:
        r["config"] = loads(r["config"], {})
    return {"items": rows}


@route("POST", "/data-sources/{sid}/test", perm="data_sources.manage", tags=["governance"], summary="Test an integration connection")
def test_source(ctx: Ctx):
    s = db.one("SELECT * FROM data_sources WHERE id=:id", {"id": ctx.path["sid"]})
    if not s:
        raise ApiError(404, "not_found", "Data source not found.")
    t = now_iso()
    if s["status"] == "demo":
        result = {"ok": True, "status": "demo", "message": "Sample dataset is available locally. Live sources are not connected yet."}
    elif s["status"] == "not_configured":
        result = {"ok": False, "status": "not_configured", "message": "No credentials or endpoint are configured, so no connection was attempted."}
        db.execute("UPDATE data_sources SET last_attempt_at=:t, last_error=:e WHERE id=:id", {"t": t, "e": result["message"], "id": s["id"]})
    else:
        result = {"ok": False, "status": "error", "message": "The adapter for this source is not implemented in this build (planned in a later phase)."}
        db.execute("UPDATE data_sources SET status='error', last_attempt_at=:t, last_error=:e WHERE id=:id", {"t": t, "e": result["message"], "id": s["id"]})
    audit.record("data_source.tested", "data", actor=ctx.user, entity_type="data_source", entity_id=s["id"], ip=ctx.ip, detail=result)
    return result


@route("GET", "/system/health", perm="system.view", tags=["governance"], summary="System health")
def system_health(ctx: Ctx):
    t0 = time.perf_counter()
    db.scalar("SELECT 1 AS one")
    db_ms = round((time.perf_counter() - t0) * 1000, 2)
    counts = {k: db.scalar(f"SELECT COUNT(*) AS n FROM {k}") for k in
              ("users", "parcels", "dcs_records", "crop_predictions", "verification_cases", "satellite_scenes", "audit_logs", "user_sessions")}
    active_sessions = db.scalar("SELECT COUNT(*) AS n FROM user_sessions WHERE revoked_at IS NULL AND expires_at>:t", {"t": now_iso()})
    migs = db.all("SELECT version, applied_at FROM schema_migrations ORDER BY version")
    jobs = db.all("SELECT status, COUNT(*) AS n FROM ingestion_jobs GROUP BY status")
    return {"status": "ok", "environment": settings.env, "database": {"dialect": db.dialect, "latency_ms": db_ms, "migrations": migs},
            "uptime_s": int(time.time() - STARTED), "counts": counts, "active_sessions": active_sessions, "jobs": {r["status"]: r["n"] for r in jobs},
            "audit_chain": audit.verify(), "workers": {"celery": "not_configured", "redis": "not_configured"},
            "demo_data": bool(db.scalar("SELECT COUNT(*) AS n FROM parcels WHERE is_demo=1"))}


@route("GET", "/approvals", perm="cases.view", tags=["governance"], summary="Pending approvals in scope")
def approvals(ctx: Ctx):
    rows = db.all("SELECT a.*, u.full_name AS requested_by_name FROM approvals a LEFT JOIN users u ON u.id=a.requested_by WHERE a.status='pending' ORDER BY a.created_at DESC")
    ds = ctx.user.district_scope()
    if ds is not None:
        rows = [r for r in rows if r["district_code"] is None or r["district_code"] in ds]
    return {"items": rows}
