import secrets
import uuid
from datetime import datetime, timedelta, timezone


def now() -> datetime:
    return datetime.now(timezone.utc)


def now_iso() -> str:
    return now().isoformat(timespec="seconds")


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds")


def parse_iso(s: str) -> datetime:
    return datetime.fromisoformat(s)


def in_minutes(m: float) -> str:
    return iso(now() + timedelta(minutes=m))


def new_id(prefix: str = "") -> str:
    u = uuid.uuid4().hex
    return f"{prefix}_{u[:20]}" if prefix else u


def token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)
