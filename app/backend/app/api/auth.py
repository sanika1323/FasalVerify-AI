"""Authentication, MFA, invitations, password recovery and the signed-in user's own settings."""
from __future__ import annotations

from datetime import timedelta
from typing import Literal, Optional

from pydantic import BaseModel, Field

from .. import audit
from ..config import settings
from ..db import db, dumps, loads
from ..http import CSRF_COOKIE, DEVICE_COOKIE, SESSION_COOKIE, ApiError, Ctx, route
from ..security import PASSWORD_RULES, hash_password, new_totp_secret, password_problems, totp_uri, verify_password, verify_totp
from ..services import auth_service as S
from ..util import iso, now, now_iso, parse_iso


class LoginIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=200)
    remember_device: bool = False


class SignupIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=200)
    organisation: Optional[str] = Field(default=None, max_length=160)
    accept_terms: bool = False


class MfaVerifyIn(BaseModel):
    challenge: str
    code: str = Field(min_length=6, max_length=8)
    remember_device: bool = False


class ForgotIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)


class ResetIn(BaseModel):
    token: str
    password: str = Field(min_length=1, max_length=200)


class AcceptInviteIn(BaseModel):
    token: str
    password: str = Field(min_length=1, max_length=200)


class CodeIn(BaseModel):
    code: str = Field(min_length=6, max_length=8)


class PasswordIn(BaseModel):
    password: str


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str


class PreferencesIn(BaseModel):
    theme: Optional[Literal["dark", "light", "system"]] = None
    language: Optional[Literal["en", "mr"]] = None
    season: Optional[str] = None
    density: Optional[Literal["comfortable", "compact"]] = None
    reduced_motion: Optional[bool] = None
    sidebar_collapsed: Optional[bool] = None
    default_workspace: Optional[str] = None


class OnboardingIn(BaseModel):
    preferences: PreferencesIn
    dashboard_template: Optional[str] = None


def user_payload(p) -> dict:
    u = db.one("SELECT u.*, o.name AS org_name, o.department FROM users u JOIN organisations o ON o.id=u.organisation_id WHERE u.id=:id", {"id": p.id})
    roles = db.all("SELECT r.id, r.name FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=:u", {"u": p.id})
    juris = []
    for j in p.jurisdictions:
        table = {"state": "states", "district": "districts", "taluka": "talukas", "village": "villages"}[j["level"]]
        row = db.one(f"SELECT name FROM {table} WHERE code=:c", {"c": j["code"]})
        juris.append({**j, "name": "All areas" if j["code"] == "*" else (row["name"] if row else j["code"])})
    return {"id": p.id, "email": p.email, "full_name": p.full_name, "designation": u["designation"],
            "organisation": {"id": u["organisation_id"], "name": u["org_name"], "department": u["department"]},
            "roles": roles, "permissions": sorted(p.permissions), "jurisdictions": juris, "preferences": p.preferences,
            "onboarding_completed": p.onboarding_completed, "mfa_enabled": p.mfa_enabled, "last_login_at": u["last_login_at"]}


def _start_session(ctx: Ctx, user: dict, remember: bool, outcome_note: str = "success") -> dict:
    t, csrf = S.create_session(user["id"], ctx.ip, ctx.user_agent)
    ctx.set_cookie(SESSION_COOKIE, t, httponly=True)
    ctx.set_cookie(CSRF_COOKIE, csrf, httponly=False)
    if remember:
        dev = S.add_trusted_device(user["id"], ctx.user_agent or "browser")
        ctx.set_cookie(DEVICE_COOKIE, dev, httponly=True, max_age=settings.remember_device_days * 86400)
    db.execute("UPDATE users SET failed_logins=0, locked_until=NULL, last_login_at=:t WHERE id=:id", {"t": now_iso(), "id": user["id"]})
    S.log_login(user["email"], outcome_note, ctx.ip, ctx.user_agent, user["id"])
    audit.record("auth.login", "auth", actor_email=user["email"], entity_type="user", entity_id=user["id"], ip=ctx.ip)
    p = S.resolve_session(t)
    return {"authenticated": True, "csrf_token": csrf, "user": user_payload(p)}


@route("POST", "/auth/login", auth=False, body=LoginIn, tags=["auth"], rate_limit=settings.auth_rate_limit_per_minute,
       summary="Sign in with email and password")
def login(ctx: Ctx):
    email = ctx.body.email.strip().lower()
    u = db.one("SELECT * FROM users WHERE lower(email)=:e", {"e": email})
    generic = ApiError(401, "invalid_credentials", "The email or password is incorrect.")
    if not u:
        verify_password(ctx.body.password, None)
        S.log_login(email, "unknown_user", ctx.ip, ctx.user_agent)
        raise generic
    if u["locked_until"] and now() < parse_iso(u["locked_until"]):
        S.log_login(email, "locked", ctx.ip, ctx.user_agent, u["id"])
        raise ApiError(423, "account_locked", "This account is temporarily locked after repeated failed sign-in attempts.",
                       {"locked_until": u["locked_until"]})
    if u["status"] != "active":
        S.log_login(email, "inactive", ctx.ip, ctx.user_agent, u["id"])
        raise ApiError(403, "account_inactive", "This account is not active. Contact your administrator.")
    if not verify_password(ctx.body.password, u["password_hash"]):
        fails = u["failed_logins"] + 1
        locked = None
        if fails >= settings.lockout_threshold:
            locked = iso(now() + timedelta(minutes=settings.lockout_minutes))
            audit.record("auth.lockout", "auth", actor_email=email, entity_type="user", entity_id=u["id"], ip=ctx.ip)
        db.execute("UPDATE users SET failed_logins=:f, locked_until=:l WHERE id=:id", {"f": 0 if locked else fails, "l": locked, "id": u["id"]})
        S.log_login(email, "bad_password", ctx.ip, ctx.user_agent, u["id"])
        if locked:
            raise ApiError(423, "account_locked", f"Too many failed attempts. The account is locked for {settings.lockout_minutes} minutes.",
                           {"locked_until": locked})
        raise ApiError(401, "invalid_credentials", "The email or password is incorrect.",
                       {"attempts_remaining": settings.lockout_threshold - fails})
    if u["mfa_enabled"] and not S.trusted_device_ok(u["id"], ctx.request.cookies.get(DEVICE_COOKIE)):
        challenge = S.issue_token(u["id"], "mfa_challenge", 5, dumps({"remember": ctx.body.remember_device}))
        S.log_login(email, "mfa_required", ctx.ip, ctx.user_agent, u["id"])
        return {"authenticated": False, "mfa_required": True, "challenge": challenge}
    return _start_session(ctx, u, ctx.body.remember_device)


@route("POST", "/auth/mfa/verify", auth=False, body=MfaVerifyIn, tags=["auth"], rate_limit=settings.auth_rate_limit_per_minute,
       summary="Complete sign-in with a 6-digit authenticator code")
def mfa_verify(ctx: Ctx):
    tok = S.find_token(ctx.body.challenge, "mfa_challenge")
    if not tok:
        raise ApiError(401, "challenge_expired", "The verification step expired. Please sign in again.")
    u = db.one("SELECT * FROM users WHERE id=:id", {"id": tok["user_id"]})
    if not verify_totp(u["mfa_secret"] or "", ctx.body.code):
        S.log_login(u["email"], "mfa_failed", ctx.ip, ctx.user_agent, u["id"])
        raise ApiError(401, "invalid_code", "That code is not valid. Check your authenticator app and try again.")
    S.consume_token(tok["id"])
    return _start_session(ctx, u, ctx.body.remember_device or loads(tok["payload"], {}).get("remember", False))


@route("POST", "/auth/logout", tags=["auth"], summary="Sign out of this session")
def logout(ctx: Ctx):
    S.revoke_session(ctx.user.session_id)
    audit.record("auth.logout", "auth", actor=ctx.user, ip=ctx.ip)
    ctx.clear_cookie(SESSION_COOKIE)
    ctx.clear_cookie(CSRF_COOKIE)
    return {"ok": True}


@route("GET", "/auth/session", auth=False, tags=["auth"], summary="Current session and user, if signed in")
def session(ctx: Ctx):
    if ctx.principal is None:
        return {"authenticated": False}
    return {"authenticated": True, "csrf_token": ctx.principal.csrf_token, "user": user_payload(ctx.principal),
            "session_idle_minutes": settings.session_idle_minutes}


@route("GET", "/auth/sso", auth=False, tags=["auth"], summary="Institutional SSO (OIDC) availability")
def sso(ctx: Ctx):
    if not settings.oidc_issuer:
        return {"configured": False, "message": "Institutional single sign-on is not configured for this deployment."}
    return {"configured": True, "issuer": settings.oidc_issuer, "authorize_url": f"{settings.oidc_issuer.rstrip('/')}/authorize"}


@route("POST", "/auth/password/forgot", auth=False, body=ForgotIn, tags=["auth"], rate_limit=5, summary="Request a password-reset link")
def forgot(ctx: Ctx):
    email = ctx.body.email.strip().lower()
    u = db.one("SELECT * FROM users WHERE lower(email)=:e AND status='active'", {"e": email})
    resp = {"ok": True, "message": "If an active account exists for that email, a reset link has been issued."}
    if u:
        t = S.issue_token(u["id"], "password_reset", 30)
        audit.record("auth.password_reset_requested", "auth", actor_email=email, entity_type="user", entity_id=u["id"], ip=ctx.ip)
        link = f"{settings.public_base_url}/#/reset-password?token={t}"
        if not settings.smtp_host:
            resp["delivery"] = "email_not_configured"
            if settings.is_dev:
                resp["dev_reset_link"] = link  # development convenience only; never returned in staging/production
    return resp


@route("POST", "/auth/password/reset", auth=False, body=ResetIn, tags=["auth"], rate_limit=10, summary="Set a new password with a reset token")
def reset(ctx: Ctx):
    tok = S.find_token(ctx.body.token, "password_reset")
    if not tok:
        raise ApiError(400, "token_invalid", "This reset link is invalid or has expired. Request a new one.")
    probs = password_problems(ctx.body.password)
    if probs:
        raise ApiError(422, "weak_password", PASSWORD_RULES, [{"field": "password", "message": m} for m in probs])
    db.execute("UPDATE users SET password_hash=:h, failed_logins=0, locked_until=NULL, updated_at=:t WHERE id=:id",
               {"h": hash_password(ctx.body.password), "t": now_iso(), "id": tok["user_id"]})
    S.consume_token(tok["id"])
    S.revoke_all_sessions(tok["user_id"])
    audit.record("auth.password_reset", "auth", entity_type="user", entity_id=tok["user_id"], ip=ctx.ip, actor_email="(reset link)")
    return {"ok": True}


@route("GET", "/auth/invitations/{token}", auth=False, tags=["auth"], summary="Look up an invitation")
def invitation(ctx: Ctx):
    tok = S.find_token(ctx.path["token"], "invitation")
    if not tok:
        raise ApiError(404, "invitation_invalid", "This invitation is invalid, already used or expired.")
    u = db.one("SELECT u.email, u.full_name, u.designation, o.name AS org FROM users u JOIN organisations o ON o.id=u.organisation_id WHERE u.id=:id",
               {"id": tok["user_id"]})
    roles = [r["name"] for r in db.all("SELECT r.name FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=:u", {"u": tok["user_id"]})]
    return {**u, "roles": roles, "expires_at": tok["expires_at"], "password_rules": PASSWORD_RULES}


@route("POST", "/auth/invitations/accept", auth=False, body=AcceptInviteIn, tags=["auth"], rate_limit=10, summary="Activate an invited account")
def accept_invitation(ctx: Ctx):
    tok = S.find_token(ctx.body.token, "invitation")
    if not tok:
        raise ApiError(400, "invitation_invalid", "This invitation is invalid, already used or expired.")
    probs = password_problems(ctx.body.password)
    if probs:
        raise ApiError(422, "weak_password", PASSWORD_RULES, [{"field": "password", "message": m} for m in probs])
    db.execute("UPDATE users SET password_hash=:h, status='active', updated_at=:t WHERE id=:id AND status='invited'",
               {"h": hash_password(ctx.body.password), "t": now_iso(), "id": tok["user_id"]})
    S.consume_token(tok["id"])
    u = db.one("SELECT * FROM users WHERE id=:id", {"id": tok["user_id"]})
    audit.record("user.activated", "user", actor_email=u["email"], entity_type="user", entity_id=u["id"], ip=ctx.ip)
    return _start_session(ctx, u, False)


@route("POST", "/auth/signup", auth=False, body=SignupIn, status=201, tags=["auth"], rate_limit=max(5, settings.auth_rate_limit_per_minute // 4),
       summary="Create a self-registered account (read-only Demo Explorer role)")
def signup(ctx: Ctx):
    import re
    from ..rbac import PLATFORM_ADMIN_ROLE
    from ..util import new_id
    if not settings.allow_signup:
        raise ApiError(403, "signup_disabled", "Self sign-up is turned off on this deployment. Ask your administrator for an invitation.")
    b = ctx.body
    email = b.email.strip().lower()
    errors = []
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]{2,}", email):
        errors.append({"field": "email", "message": "Enter a valid email address."})
    if len(b.full_name.strip()) < 2:
        errors.append({"field": "full_name", "message": "Enter your full name."})
    if not b.accept_terms:
        errors.append({"field": "accept_terms", "message": "Please accept the terms to continue."})
    errors += [{"field": "password", "message": m} for m in password_problems(b.password)]
    if errors:
        raise ApiError(422, "validation_error", "Please correct the highlighted fields.", errors)
    if db.one("SELECT id FROM users WHERE lower(email)=:e", {"e": email}):
        raise ApiError(409, "email_exists", "An account with this email already exists. Sign in instead, or reset your password.",
                       [{"field": "email", "message": "This email is already registered."}])
    uid, t = new_id("usr"), now_iso()
    with db.transaction():
        org = db.one("SELECT id FROM organisations ORDER BY created_at LIMIT 1")
        if not org:
            org = {"id": new_id("org")}
            db.insert("organisations", {"id": org["id"], "name": (b.organisation or "").strip() or "My organisation", "department": None, "state_code": None, "created_at": t})
        db.insert("users", {"id": uid, "organisation_id": org["id"], "email": email, "full_name": b.full_name.strip(),
                            "designation": (b.organisation or "").strip() or "Self-registered", "phone": None,
                            "password_hash": hash_password(b.password), "status": "active", "mfa_enabled": 0, "mfa_secret": None,
                            "failed_logins": 0, "locked_until": None, "last_login_at": None, "onboarding_completed": 1,
                            "preferences": dumps({"theme": "light", "language": "en"}), "created_at": t, "updated_at": t})
        # No role or area is assigned at sign-up. People choose their geography, season and role inside
        # the workspaces they create. Only the very first account becomes platform administrator,
        # so that somebody can manage users and integrations.
        first = not db.scalar("SELECT COUNT(*) AS n FROM user_roles WHERE role_id=:r", {"r": PLATFORM_ADMIN_ROLE})
        if first:
            db.insert("user_roles", {"user_id": uid, "role_id": PLATFORM_ADMIN_ROLE})
            db.insert("user_jurisdictions", {"user_id": uid, "level": "state", "code": "*"})
    audit.record("user.signed_up", "user", actor_email=email, entity_type="user", entity_id=uid, ip=ctx.ip,
                 detail={"platform_admin": first, "organisation": b.organisation})
    u = db.one("SELECT * FROM users WHERE id=:id", {"id": uid})
    return _start_session(ctx, u, False)


# ------------------------------------------------------------------ the signed-in user
@route("POST", "/me/mfa/setup", tags=["me"], summary="Start authenticator-app enrolment")
def mfa_setup(ctx: Ctx):
    secret = new_totp_secret()
    db.execute("DELETE FROM auth_tokens WHERE user_id=:u AND purpose='mfa_challenge' AND payload LIKE '%enrol%'", {"u": ctx.user.id})
    S.issue_token(ctx.user.id, "mfa_challenge", 10, dumps({"enrol": secret}))
    return {"secret": secret, "otpauth_uri": totp_uri(secret, ctx.user.email)}


@route("POST", "/me/mfa/enable", body=CodeIn, tags=["me"], summary="Confirm enrolment with a code from the app")
def mfa_enable(ctx: Ctx):
    rows = db.all("SELECT * FROM auth_tokens WHERE user_id=:u AND purpose='mfa_challenge' AND used_at IS NULL ORDER BY created_at DESC", {"u": ctx.user.id})
    for r in rows:
        secret = loads(r["payload"], {}).get("enrol")
        if secret and now() < parse_iso(r["expires_at"]) and verify_totp(secret, ctx.body.code):
            db.execute("UPDATE users SET mfa_enabled=1, mfa_secret=:s, updated_at=:t WHERE id=:id", {"s": secret, "t": now_iso(), "id": ctx.user.id})
            S.consume_token(r["id"])
            audit.record("auth.mfa_enabled", "auth", actor=ctx.user, entity_type="user", entity_id=ctx.user.id, ip=ctx.ip)
            return {"ok": True}
    raise ApiError(400, "invalid_code", "That code did not match. Make sure your device clock is correct and try again.")


@route("POST", "/me/mfa/disable", body=PasswordIn, tags=["me"], summary="Turn off MFA (password required)")
def mfa_disable(ctx: Ctx):
    u = db.one("SELECT password_hash FROM users WHERE id=:id", {"id": ctx.user.id})
    if not verify_password(ctx.body.password, u["password_hash"]):
        raise ApiError(401, "invalid_credentials", "Password is incorrect.")
    if "state_admin" in ctx.user.roles:
        raise ApiError(403, "mfa_required_for_role", "MFA cannot be turned off for State Administrator accounts.")
    db.execute("UPDATE users SET mfa_enabled=0, mfa_secret=NULL WHERE id=:id", {"id": ctx.user.id})
    audit.record("auth.mfa_disabled", "auth", actor=ctx.user, entity_type="user", entity_id=ctx.user.id, ip=ctx.ip)
    return {"ok": True}


@route("POST", "/me/password", body=ChangePasswordIn, tags=["me"], summary="Change own password")
def change_password(ctx: Ctx):
    u = db.one("SELECT password_hash FROM users WHERE id=:id", {"id": ctx.user.id})
    if not verify_password(ctx.body.current_password, u["password_hash"]):
        raise ApiError(401, "invalid_credentials", "Current password is incorrect.")
    probs = password_problems(ctx.body.new_password)
    if probs:
        raise ApiError(422, "weak_password", PASSWORD_RULES, [{"field": "new_password", "message": m} for m in probs])
    db.execute("UPDATE users SET password_hash=:h, updated_at=:t WHERE id=:id", {"h": hash_password(ctx.body.new_password), "t": now_iso(), "id": ctx.user.id})
    db.execute("UPDATE user_sessions SET revoked_at=:t WHERE user_id=:u AND id<>:s AND revoked_at IS NULL", {"t": now_iso(), "u": ctx.user.id, "s": ctx.user.session_id})
    audit.record("auth.password_changed", "auth", actor=ctx.user, entity_type="user", entity_id=ctx.user.id, ip=ctx.ip)
    return {"ok": True}


@route("GET", "/me/login-history", tags=["me"], summary="Own recent sign-in events")
def login_history(ctx: Ctx):
    return {"items": db.all("SELECT outcome, ip, user_agent, created_at FROM login_events WHERE user_id=:u ORDER BY created_at DESC LIMIT 50", {"u": ctx.user.id})}


@route("GET", "/me/sessions", tags=["me"], summary="Own active sessions")
def my_sessions(ctx: Ctx):
    rows = db.all("SELECT id, ip, user_agent, created_at, last_seen_at, expires_at FROM user_sessions WHERE user_id=:u AND revoked_at IS NULL ORDER BY last_seen_at DESC",
                  {"u": ctx.user.id})
    for r in rows:
        r["current"] = r["id"] == ctx.user.session_id
    return {"items": rows}


@route("DELETE", "/me/sessions/{session_id}", tags=["me"], summary="Sign out another session")
def end_session(ctx: Ctx):
    db.execute("UPDATE user_sessions SET revoked_at=:t WHERE id=:id AND user_id=:u", {"t": now_iso(), "id": ctx.path["session_id"], "u": ctx.user.id})
    return {"ok": True}


@route("PATCH", "/me/preferences", body=PreferencesIn, tags=["me"], summary="Update own preferences (theme, language, season…)")
def preferences(ctx: Ctx):
    prefs = dict(ctx.user.preferences)
    prefs.update({k: v for k, v in ctx.body.model_dump().items() if v is not None})
    if "season" in prefs and not db.one("SELECT code FROM seasons WHERE code=:c", {"c": prefs["season"]}):
        raise ApiError(422, "validation_error", "Unknown season.")
    db.execute("UPDATE users SET preferences=:p, updated_at=:t WHERE id=:id", {"p": dumps(prefs), "t": now_iso(), "id": ctx.user.id})
    return {"preferences": prefs}


@route("POST", "/me/onboarding", body=OnboardingIn, tags=["me"], summary="Complete onboarding")
def onboarding(ctx: Ctx):
    prefs = dict(ctx.user.preferences)
    prefs.update({k: v for k, v in ctx.body.preferences.model_dump().items() if v is not None})
    db.execute("UPDATE users SET preferences=:p, onboarding_completed=1, updated_at=:t WHERE id=:id", {"p": dumps(prefs), "t": now_iso(), "id": ctx.user.id})
    from ..services.workspaces import ensure_workspace
    ensure_workspace(ctx.user, ctx.body.dashboard_template)
    audit.record("user.onboarding_completed", "user", actor=ctx.user, entity_type="user", entity_id=ctx.user.id, ip=ctx.ip)
    return {"ok": True}
