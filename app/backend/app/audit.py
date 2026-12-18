"""Append-only, hash-chained audit log. Any edit to a past row breaks the chain and is detected by verify()."""
from __future__ import annotations

import hashlib
import threading

from .db import db, dumps
from .util import new_id, now_iso

GENESIS = "0" * 64
_lock = threading.Lock()


def _row_hash(prev: str, row: dict) -> str:
    canon = dumps({k: row.get(k) for k in ("id", "ts", "actor_id", "actor_email", "action", "category", "entity_type", "entity_id", "ip", "detail")})
    return hashlib.sha256((prev + canon).encode()).hexdigest()


def record(action: str, category: str, *, actor=None, entity_type: str | None = None, entity_id: str | None = None,
           ip: str | None = None, detail: dict | None = None, actor_email: str | None = None) -> str:
    with _lock:
        last = db.one("SELECT row_hash FROM audit_logs ORDER BY seq DESC LIMIT 1")
        prev = last["row_hash"] if last else GENESIS
        row = {
            "id": new_id("aud"), "ts": now_iso(),
            "actor_id": getattr(actor, "id", None), "actor_email": getattr(actor, "email", None) or actor_email,
            "action": action, "category": category, "entity_type": entity_type, "entity_id": entity_id,
            "ip": ip, "detail": dumps(detail or {}),
        }
        row["prev_hash"] = prev
        row["row_hash"] = _row_hash(prev, row)
        db.insert("audit_logs", row)
        return row["id"]


def verify() -> dict:
    prev = GENESIS
    n = 0
    for row in db.all("SELECT * FROM audit_logs ORDER BY seq"):
        if row["prev_hash"] != prev or _row_hash(prev, row) != row["row_hash"]:
            return {"valid": False, "checked": n, "broken_at": row["id"]}
        prev = row["row_hash"]
        n += 1
    return {"valid": True, "checked": n, "broken_at": None}
