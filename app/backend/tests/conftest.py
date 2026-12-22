"""Starts a real server on a temporary SQLite database and provides signed-in HTTP clients."""
import os
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import pytest
import requests

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))

DEMO_PASSWORD = "FasalVerify@2026"
ADMIN_TOTP = "JBSWY3DPEHPK3PXPFASALV2D"


def _free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def _start(sample_data: bool):
    tmp = tempfile.mkdtemp()
    port = _free_port()
    env = {**os.environ, "FV_DATABASE_URL": f"sqlite:///{tmp}/test.db", "FV_ENV": "development", "FV_SECRET_KEY": "test-secret",
           "FV_AUTH_RATE_LIMIT": "500", "FV_PUBLIC_BASE_URL": f"http://127.0.0.1:{port}",
           "FV_GEO_PROVIDER": f"fixture:{BACKEND / 'tests' / 'fixtures' / 'geo.json'}", "FV_STORAGE_DIR": f"{tmp}/files"}
    if sample_data:   # test-only generated records for the legacy parcel / case / dashboard modules
        subprocess.run([sys.executable, "-c", "from app.main import bootstrap; bootstrap()\nfrom app.db import db\n"
                        "from tests.sample_data import seed_demo\nwith db.transaction(): seed_demo()"], cwd=BACKEND, env=env, check=True)
    proc = subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--port", str(port), "--log-level", "warning"],
                            cwd=BACKEND, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    base = f"http://127.0.0.1:{port}"
    for _ in range(100):
        try:
            if requests.get(base + "/api/v1/health", timeout=1).status_code == 200:
                break
        except requests.RequestException:
            time.sleep(0.2)
    else:
        proc.kill()
        raise RuntimeError(proc.stdout.read().decode())
    return proc, base


@pytest.fixture(scope="session")
def server():
    proc, base = _start(sample_data=True)
    yield base
    proc.terminate()
    proc.wait(10)


@pytest.fixture(scope="session")
def fresh_server():
    """An empty installation: no accounts, no geography, no sample data."""
    proc, base = _start(sample_data=False)
    yield base
    proc.terminate()
    proc.wait(10)


class Client:
    def __init__(self, base):
        self.base = base
        self.s = requests.Session()
        self.csrf = None

    def req(self, method, path, **kw):
        headers = kw.pop("headers", {})
        if self.csrf and method in ("POST", "PUT", "PATCH", "DELETE"):
            headers.setdefault("X-CSRF-Token", self.csrf)
        return self.s.request(method, self.base + "/api/v1" + path, headers=headers, timeout=30, **kw)

    def get(self, p, **kw): return self.req("GET", p, **kw)
    def post(self, p, **kw): return self.req("POST", p, **kw)
    def put(self, p, **kw): return self.req("PUT", p, **kw)
    def patch(self, p, **kw): return self.req("PATCH", p, **kw)
    def delete(self, p, **kw): return self.req("DELETE", p, **kw)

    def login(self, email, password=DEMO_PASSWORD, totp_secret=None):
        r = self.post("/auth/login", json={"email": email, "password": password})
        body = r.json()
        if body.get("mfa_required"):
            from app.security import totp_now
            r = self.post("/auth/mfa/verify", json={"challenge": body["challenge"], "code": totp_now(totp_secret or ADMIN_TOTP)})
            body = r.json()
        assert r.status_code == 200, body
        self.csrf = body["csrf_token"]
        return body


@pytest.fixture
def client(server):
    return Client(server)


@pytest.fixture
def admin(server):
    c = Client(server)
    c.login("admin@fasalverify.demo")
    return c


@pytest.fixture
def amravati(server):
    c = Client(server)
    c.login("officer.amravati@fasalverify.demo")
    return c


@pytest.fixture
def talathi(server):
    c = Client(server)
    c.login("talathi.morshi@fasalverify.demo")
    return c
