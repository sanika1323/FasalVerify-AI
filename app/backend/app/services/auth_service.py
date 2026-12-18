from __future__ import annotations

from datetime import timedelta

from ..config import settings
from ..db import db
from ..rbac import Principal, load_principal
from ..security import keyed_hash
from ..util import iso, new_id, now, now_iso, parse_iso, token


def create_session(user_id: str, ip: str, ua: str) -> tuple[str, str]:
    t = token(32)
    csrf = token(24)
    ts = now()
    db.insert("user_sessions", {"id": new_id("ses"), "user_id": user_id, "token_hash": keyed_hash(t), "csrf_token": csrf,
                                "ip": ip, "user_agent": ua, "created_at": iso(ts), "last_seen_at": iso(ts),
                                "expires_at": iso(ts + timedelta(hours=settings.session_absolute_hours)), "revoked_at": None})
    return t, csrf


def resolve_session(t: str) -> Principal | None:
    s = db.one("SELECT * FROM user_sessions WHERE token_hash=:h", {"h": keyed_hash(t)})
    if not s or s["revoked_at"]:
        return None
    ts = now()
    if ts >= parse_iso(s["expires_at"]) or ts - parse_iso(s["last_seen_at"]) > timedelta(minutes=settings.session_idle_minutes):
        db.execute("UPDATE user_sessions SET revoked_at=:t WHERE id=:id", {"t": iso(ts), "id": s["id"]})
        return None
    if ts - parse_iso(s["last_seen_at"]) > timedelta(seconds=60):
        db.execute("UPDATE user_sessions SET last_seen_at=:t WHERE id=:id", {"t": iso(ts), "id": s["id"]})
    p = load_principal(s["user_id"])
    if p is None:
        return None
    p.session_id, p.csrf_token = s["id"], s["csrf_token"]
    return p


def revoke_session(session_id: str) -> None:
    db.execute("UPDATE user_sessions SET revoked_at=:t WHERE id=:id AND revoked_at IS NULL", {"t": now_iso(), "id": session_id})


def revoke_all_sessions(user_id: str) -> None:
    db.execute("UPDATE user_sessions SET revoked_at=:t WHERE user_id=:u AND revoked_at IS NULL", {"t": now_iso(), "u": user_id})


def issue_token(user_id: str, purpose: str, minutes: int, payload: str = "{}") -> str:
    t = token(32)
    db.insert("auth_tokens", {"id": new_id("tok"), "user_id": user_id, "purpose": purpose, "token_hash": keyed_hash(t), "payload": payload,
                              "created_at": now_iso(), "expires_at": iso(now() + timedelta(minutes=minutes)), "used_at": None})
    return t


def find_token(t: str, purpose: str) -> dict | None:
    row = db.one("SELECT * FROM auth_tokens WHERE token_hash=:h AND purpose=:p", {"h": keyed_hash(t or ""), "p": purpose})
    if not row or row["used_at"] or now() >= parse_iso(row["expires_at"]):
        return None
    return row


def consume_token(token_id: str) -> None:
    db.execute("UPDATE auth_tokens SET used_at=:t WHERE id=:id", {"t": now_iso(), "id": token_id})


def trusted_device_ok(user_id: str, device_token: str | None) -> bool:
    if not device_token:
        return False
    row = db.one("SELECT * FROM trusted_devices WHERE token_hash=:h AND user_id=:u", {"h": keyed_hash(device_token), "u": user_id})
    return bool(row and now() < parse_iso(row["expires_at"]))


def add_trusted_device(user_id: str, label: str) -> str:
    t = token(32)
    db.insert("trusted_devices", {"id": new_id("dev"), "user_id": user_id, "token_hash": keyed_hash(t), "label": label[:120],
                                  "created_at": now_iso(), "expires_at": iso(now() + timedelta(days=settings.remember_device_days))})
    return t


def log_login(email: str, outcome: str, ip: str, ua: str, user_id: str | None = None) -> None:
    db.insert("login_events", {"id": new_id("lgn"), "user_id": user_id, "email": email, "outcome": outcome, "ip": ip,
                               "user_agent": ua, "created_at": now_iso()})
