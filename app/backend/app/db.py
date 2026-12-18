"""Thin database adapter.

SQL is written once with :named parameters and runs on SQLite (zero-install development)
or PostgreSQL (production, when the `psycopg` driver is installed). Schema uses a portable
subset of types so the same migrations apply to both; dialect-specific statements live in
migrations/<dialect>/.
"""
from __future__ import annotations

import json
import re
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

from .config import settings

_PARAM = re.compile(r"(?<!:):([a-zA-Z_][a-zA-Z0-9_]*)")


class Database:
    def __init__(self, url: str):
        self.url = url
        if url.startswith("sqlite:///"):
            self.dialect = "sqlite"
            self.path = url[len("sqlite:///"):]
            Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        elif url.startswith(("postgresql://", "postgres://")):
            self.dialect = "postgresql"
            try:
                import psycopg  # noqa: F401
            except ImportError as e:  # pragma: no cover - depends on environment
                raise RuntimeError("PostgreSQL URL configured but the 'psycopg' package is not installed. "
                                   "Run: pip install 'psycopg[binary]'") from e
        else:
            raise ValueError(f"Unsupported database URL: {url}")
        self._local = threading.local()

    # ---------------------------------------------------------------- connections
    def _connect(self):
        if self.dialect == "sqlite":
            conn = sqlite3.connect(self.path, timeout=30, isolation_level=None, check_same_thread=False)
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys = ON")
            conn.execute("PRAGMA journal_mode = WAL")
            conn.execute("PRAGMA busy_timeout = 30000")
            return conn
        import psycopg
        from psycopg.rows import dict_row
        return psycopg.connect(self.url, autocommit=True, row_factory=dict_row)

    def conn(self):
        c = getattr(self._local, "conn", None)
        if c is None:
            c = self._local.conn = self._connect()
        return c

    def _sql(self, sql: str) -> str:
        if self.dialect == "postgresql":
            return _PARAM.sub(r"%(\1)s", sql)
        return sql

    # ---------------------------------------------------------------- helpers
    def execute(self, sql: str, params: dict | None = None):
        cur = self.conn().cursor()
        cur.execute(self._sql(sql), params or {})
        return cur

    def all(self, sql: str, params: dict | None = None) -> list[dict]:
        return [dict(r) for r in self.execute(sql, params).fetchall()]

    def one(self, sql: str, params: dict | None = None) -> dict | None:
        r = self.execute(sql, params).fetchone()
        return dict(r) if r else None

    def scalar(self, sql: str, params: dict | None = None) -> Any:
        r = self.execute(sql, params).fetchone()
        if r is None:
            return None
        return list(dict(r).values())[0] if not isinstance(r, tuple) else r[0]

    def insert(self, table: str, row: dict) -> None:
        cols = ", ".join(row)
        vals = ", ".join(f":{k}" for k in row)
        self.execute(f"INSERT INTO {table} ({cols}) VALUES ({vals})", row)

    def insert_many(self, table: str, rows: list[dict]) -> None:
        if not rows:
            return
        cols = list(rows[0])
        sql = self._sql(f"INSERT INTO {table} ({', '.join(cols)}) VALUES ({', '.join(':' + c for c in cols)})")
        cur = self.conn().cursor()
        cur.executemany(sql, rows)

    @contextmanager
    def transaction(self) -> Iterator["Database"]:
        c = self.conn()
        if self.dialect == "sqlite":
            c.execute("BEGIN IMMEDIATE")
            try:
                yield self
                c.execute("COMMIT")
            except Exception:
                c.execute("ROLLBACK")
                raise
        else:  # pragma: no cover
            with c.transaction():
                yield self

    def executescript(self, script: str) -> None:
        if self.dialect == "sqlite":
            self.conn().executescript(script)
        else:  # pragma: no cover
            self.conn().execute(script)

    # ---------------------------------------------------------------- migrations
    def migrate(self) -> list[str]:
        base = Path(__file__).parent / "migrations"
        self.executescript("CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)")
        done = {r["version"] for r in self.all("SELECT version FROM schema_migrations")}
        applied = []
        files = sorted(base.glob("*.sql"))
        for f in files:
            v = f.stem
            if v in done:
                continue
            script = f.read_text()
            dialect_file = base / self.dialect / f.name
            if dialect_file.exists():
                script += "\n" + dialect_file.read_text()
            self.executescript(script)
            from .util import now_iso
            self.insert("schema_migrations", {"version": v, "applied_at": now_iso()})
            applied.append(v)
        return applied


def dumps(v: Any) -> str:
    return json.dumps(v, separators=(",", ":"), sort_keys=True, default=str)


def loads(v: str | None, default: Any = None) -> Any:
    if v in (None, ""):
        return default
    return json.loads(v)


db = Database(settings.database_url)
