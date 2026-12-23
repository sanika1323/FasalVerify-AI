"""FasalVerify AI — application entry point.

Run:  uvicorn app.main:app --host 0.0.0.0 --port 8000   (from the backend/ directory)
"""
from __future__ import annotations

import html
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

from . import api  # noqa: F401  (registers routes)
from .api import admin, auth, dashboard, data, datasets, gis, platform, projects  # noqa: F401
from .config import settings
from .db import db
from .http import openapi_spec, starlette_routes

log = logging.getLogger("fasalverify")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")


def bootstrap() -> None:
    applied = db.migrate()
    if applied:
        log.info("Applied migrations: %s", applied)
    if not db.scalar("SELECT COUNT(*) AS n FROM roles"):
        from .seed import seed_integrations, seed_reference_data
        with db.transaction():
            seed_reference_data()
            seed_integrations(settings)
        log.info("Created roles, permissions and the integration registry")
    from .rbac import ensure_rbac
    with db.transaction():
        ensure_rbac()
    from .services.geodata import recover_interrupted
    recover_interrupted()
    from .services import agents, pipelines, platform as _platform  # noqa: F401  (pipelines register themselves)
    agents.recover_interrupted()
    _platform.backfill_default_projects()



@asynccontextmanager
async def lifespan(app):
    bootstrap()
    yield


class SecurityHeaders(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        resp = await call_next(request)
        h = resp.headers
        h.setdefault("X-Content-Type-Options", "nosniff")
        h.setdefault("X-Frame-Options", "DENY")
        h.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        h.setdefault("Permissions-Policy", "geolocation=(self), camera=(self), microphone=()")
        # Basemap tile hosts of the 2D map are always allowed, even if an older .env lists only the globe's hosts.
        tiles = " ".join(dict.fromkeys((settings.imagery_hosts + " https://tiles.maps.eox.at https://tile.openstreetmap.org https://server.arcgisonline.com https://*.tile.opentopomap.org https://*.basemaps.cartocdn.com").split()))
        h.setdefault("Content-Security-Policy", f"default-src 'self'; img-src 'self' data: blob: {tiles}; style-src 'self' 'unsafe-inline'; "
                                                # CesiumJS starts its web workers from blob: URLs that call importScripts(), so blob: must be
                                                # allowed for scripts and workers; WebAssembly is used by its decoders.
                                                f"script-src 'self' blob: 'wasm-unsafe-eval'; connect-src 'self' blob: data: {tiles}; worker-src 'self' blob:; font-src 'self' data:; "
                                                "frame-ancestors 'none'")
        if settings.cookie_secure:
            h.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        if request.url.path.startswith("/api/"):
            h.setdefault("Cache-Control", "no-store")
        return resp


async def health(request: Request):
    try:
        db.scalar("SELECT 1 AS one")
        return JSONResponse({"status": "ok"})
    except Exception as e:  # pragma: no cover
        return JSONResponse({"status": "error", "detail": str(e)}, status_code=503)


async def openapi(request: Request):
    return JSONResponse(openapi_spec())


async def api_docs(request: Request):
    spec = openapi_spec()
    groups: dict = {}
    for path, ops in spec["paths"].items():
        for m, op in ops.items():
            groups.setdefault(op["tags"][0], []).append((m.upper(), path, op))
    rows = []
    for tag in sorted(groups):
        rows.append(f"<h2>{html.escape(tag)}</h2><table>")
        for m, path, op in sorted(groups[tag], key=lambda x: x[1]):
            sec = "🔒" if op.get("security") else "public"
            rows.append(f"<tr><td class=m>{m}</td><td><code>{html.escape(path)}</code></td><td>{html.escape(op.get('summary', ''))}"
                        f"<div class=d>{html.escape(op.get('description', ''))}</div></td><td>{sec}</td></tr>")
        rows.append("</table>")
    body = ("<!doctype html><meta charset=utf-8><title>FasalVerify AI API</title><style>body{font:14px Inter,system-ui,sans-serif;background:#17191F;color:#E7E8EC;"
            "max-width:1100px;margin:40px auto;padding:0 24px}h1{font-weight:650}h2{margin-top:32px;color:#9B8AFB;text-transform:capitalize}table{width:100%;border-collapse:collapse}"
            "td{border-bottom:1px solid #2B2F39;padding:8px 10px;vertical-align:top}.m{font-weight:700;color:#37C9E8;width:70px}.d{color:#8A919E;font-size:12px}"
            "code{color:#F5F5F2}a{color:#37C9E8}</style><h1>FasalVerify AI API v1</h1><p>Machine-readable spec: <a href='/api/v1/openapi.json'>/api/v1/openapi.json</a>. "
            "Mutating requests need the <code>X-CSRF-Token</code> header returned at sign-in.</p>" + "".join(rows))
    return HTMLResponse(body)


def spa_routes() -> list:
    dist = Path(settings.frontend_dist)
    if not (dist / "index.html").exists():
        async def missing(request):
            return PlainTextResponse("Frontend build not found. Run: node frontend/build.mjs", status_code=503)
        return [Route("/", missing)]

    async def index(request: Request):
        return FileResponse(dist / "index.html", headers={"Cache-Control": "no-cache"})

    async def sw(request: Request):
        return FileResponse(dist / "assets" / "sw.js", media_type="application/javascript", headers={"Service-Worker-Allowed": "/", "Cache-Control": "no-cache"})
    routes = [Mount("/assets", StaticFiles(directory=dist / "assets"), name="assets"), Route("/sw.js", sw), Route("/", index)]
    if (dist / "maplibre" / "maplibre-gl.js").exists():   # 2D map engine, copied in by the front-end build
        routes.insert(0, Mount("/maplibre", StaticFiles(directory=dist / "maplibre"), name="maplibre"))
    if (dist / "cesium" / "Cesium.js").exists():          # 3D globe engine, copied in by the front-end build
        routes.insert(0, Mount("/cesium", StaticFiles(directory=dist / "cesium"), name="cesium"))
    return routes


routes = [Route("/api/v1/health", health), Route("/api/v1/openapi.json", openapi), Route("/api/docs", api_docs)] + starlette_routes() + spa_routes()
app = Starlette(routes=routes, lifespan=lifespan, middleware=[Middleware(SecurityHeaders)])
