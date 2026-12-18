"""Password hashing (scrypt), TOTP MFA (RFC 6238), opaque session tokens, CSRF and rate limiting.

Only the Python standard library is used, so security primitives have no third-party dependency.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import struct
import threading
import time
from collections import defaultdict, deque
from urllib.parse import quote

from .config import settings

# ------------------------------------------------------------------ passwords
_SCRYPT_N, _SCRYPT_R, _SCRYPT_P = 2 ** 14, 8, 1


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode(), salt=salt, n=_SCRYPT_N, r=_SCRYPT_R, p=_SCRYPT_P, dklen=32)
    return f"scrypt${_SCRYPT_N}${_SCRYPT_R}${_SCRYPT_P}${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def verify_password(password: str, stored: str | None) -> bool:
    if not stored:
        # Constant-ish time for unknown users: still perform a hash.
        hashlib.scrypt(password.encode(), salt=b"0" * 16, n=_SCRYPT_N, r=_SCRYPT_R, p=_SCRYPT_P, dklen=32)
        return False
    try:
        algo, n, r, p, salt_b64, dk_b64 = stored.split("$")
        assert algo == "scrypt"
        dk = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt_b64), n=int(n), r=int(r), p=int(p), dklen=32)
        return hmac.compare_digest(dk, base64.b64decode(dk_b64))
    except Exception:
        return False


PASSWORD_RULES = "At least 12 characters, including upper-case, lower-case, a number and a symbol."


def password_problems(pw: str) -> list[str]:
    problems = []
    if len(pw) < 12:
        problems.append("Use at least 12 characters.")
    if not any(c.islower() for c in pw):
        problems.append("Add a lower-case letter.")
    if not any(c.isupper() for c in pw):
        problems.append("Add an upper-case letter.")
    if not any(c.isdigit() for c in pw):
        problems.append("Add a number.")
    if not any(not c.isalnum() for c in pw):
        problems.append("Add a symbol.")
    return problems


# ------------------------------------------------------------------ tokens
def sha256(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def keyed_hash(s: str) -> str:
    return hmac.new(settings.effective_secret().encode(), s.encode(), hashlib.sha256).hexdigest()


# ------------------------------------------------------------------ TOTP (RFC 6238)
def new_totp_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def _hotp(secret_b32: str, counter: int, digits: int = 6) -> str:
    pad = "=" * (-len(secret_b32) % 8)
    key = base64.b32decode(secret_b32.upper() + pad)
    mac = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    o = mac[-1] & 0x0F
    code = (struct.unpack(">I", mac[o:o + 4])[0] & 0x7FFFFFFF) % (10 ** digits)
    return str(code).zfill(digits)


def totp_now(secret_b32: str, at: float | None = None, step: int = 30) -> str:
    return _hotp(secret_b32, int((at or time.time()) // step))


def verify_totp(secret_b32: str, code: str, window: int = 1, step: int = 30) -> bool:
    code = (code or "").strip().replace(" ", "")
    if not code.isdigit() or len(code) != 6:
        return False
    t = int(time.time() // step)
    return any(hmac.compare_digest(_hotp(secret_b32, t + d), code) for d in range(-window, window + 1))


def totp_uri(secret_b32: str, email: str, issuer: str = "FasalVerify AI") -> str:
    return f"otpauth://totp/{quote(issuer)}:{quote(email)}?secret={secret_b32}&issuer={quote(issuer)}&digits=6&period=30"


# ------------------------------------------------------------------ rate limiting (in-process)
class RateLimiter:
    """Sliding-window limiter. In multi-instance deployments use the Redis-backed variant (Phase 6)."""

    def __init__(self):
        self._hits: dict[str, deque] = defaultdict(deque)
        self._lock = threading.Lock()

    def allow(self, key: str, limit: int, per_seconds: int = 60) -> bool:
        now = time.monotonic()
        with self._lock:
            q = self._hits[key]
            while q and now - q[0] > per_seconds:
                q.popleft()
            if len(q) >= limit:
                return False
            q.append(now)
            return True

    def reset(self):
        with self._lock:
            self._hits.clear()


rate_limiter = RateLimiter()
