"""Small typed routing layer on Starlette: validation, auth/permission guards, errors, OpenAPI.

Handlers are plain (sync) functions receiving a Ctx; they run in Starlette's thread pool.
Mirrors FastAPI conventions so moving to FastAPI later is mechanical.
"""
from __future__ import annotations

import os
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Callable, Optional, Type

from pydantic import BaseModel, ValidationError
from starlette.concurrency import run_in_threadpool
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .config import settings
from .rbac import Principal

SESSION_COOKIE = "fv_session"
CSRF_COOKIE = "fv_csrf"
DEVICE_COOKIE = "fv_device"


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, details: Any = None):
        super().__init__(message)
        self.status, self.code, self.message, self.details = status, code, message, details


def error_response(status: int, code: str, message: str, details: Any = None) -> JSONResponse:
    body = {"error": {"code": code, "message": message}}
    if details is not None:
        body["error"]["details"] = details
    return JSONResponse(body, status_code=status)


@dataclass
class Ctx:
    request: Request
    principal: Optional[Principal]
    body: Any = None
    query: Any = None
    path: dict = field(default_factory=dict)
    ip: str = ""
    user_agent: str = ""
    cookies_out: list = field(default_factory=list)   # (name, value, kwargs) to set
    cookies_clear: list = field(default_factory=list)
    upload: Optional[dict] = None                      # {path, size, filename} for raw-body upload routes

    @property
    def user(self) -> Principal:
        assert self.principal is not None
        return self.principal

    def set_cookie(self, name, value, **kw):
        self.cookies_out.append((name, value, kw))

    def clear_cookie(self, name):
        self.cookies_clear.append(name)


@dataclass
class RouteSpec:
    method: str
    path: str
    handler: Callable
    summary: str
    tags: list
    auth: bool
    perm: Optional[str]
    body: Optional[Type[BaseModel]]
    query: Optional[Type[BaseModel]]
    status: int
    rate_limit: Optional[int]
    allow_pending_onboarding: bool = True
    upload: bool = False


ROUTES: list[RouteSpec] = []


def route(method: str, path: str, *, summary: str = "", tags: list | None = None, auth: bool = True, perm: str | None = None,
          body: Type[BaseModel] | None = None, query: Type[BaseModel] | None = None, status: int = 200, rate_limit: int | None = None,
          upload: bool = False):
    def deco(fn):
        ROUTES.append(RouteSpec(method.upper(), path, fn, summary or (fn.__doc__ or "").strip().split("\n")[0], tags or [], auth, perm,
                                body, query, status, rate_limit, upload=upload))
        return fn
    return deco


async def _receive_upload(request: Request) -> dict:
    """Stream a raw request body to a temporary file (no size held in memory)."""
    from urllib.parse import unquote
    name = unquote(request.headers.get("x-filename", "")).replace("\\", "/").split("/")[-1].strip()[:200]
    if not name:
        raise ApiError(400, "missing_filename", "The upload has no file name.")
    limit = settings.max_upload_mb * 1024 * 1024
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > limit:
        raise ApiError(413, "too_large", f"The file is larger than the {settings.max_upload_mb} MB upload limit.")
    tmp_dir = settings.storage_dir / "tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    path = str(tmp_dir / f"up_{uuid.uuid4().hex}")
    size = 0
    try:
        with open(path, "wb") as f:
            async for chunk in request.stream():
                size += len(chunk)
                if size > limit:
                    raise ApiError(413, "too_large", f"The file is larger than the {settings.max_upload_mb} MB upload limit.")
                f.write(chunk)
    except BaseException:
        if os.path.exists(path):
            os.remove(path)
        raise
    if size == 0:
        os.remove(path)
        raise ApiError(400, "empty_file", "The file is empty.")
    return {"path": path, "size": size, "filename": name}


def _client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else ""


def _make_endpoint(spec: RouteSpec):
    from .services.auth_service import resolve_session  # late import to avoid cycles
    from .security import rate_limiter

    async def endpoint(request: Request):
        rid = uuid.uuid4().hex[:12]
        t0 = time.perf_counter()
        ip = _client_ip(request)
        try:
            if spec.rate_limit and not rate_limiter.allow(f"{spec.path}:{ip}", spec.rate_limit):
                raise ApiError(429, "rate_limited", "Too many requests. Please wait a minute and try again.")
            principal = None
            token = request.cookies.get(SESSION_COOKIE)
            if token:
                principal = await run_in_threadpool(resolve_session, token)
            if spec.auth and principal is None:
                raise ApiError(401, "unauthenticated", "Your session has expired or you are not signed in.")
            if principal is not None and spec.method in ("POST", "PUT", "PATCH", "DELETE"):
                sent = request.headers.get("x-csrf-token", "")
                if not sent or sent != principal.csrf_token:
                    raise ApiError(403, "csrf_failed", "Security token missing or invalid. Reload the page and try again.")
            if spec.perm and (principal is None or not principal.can(spec.perm)):
                raise ApiError(403, "forbidden", "You do not have permission to perform this action.", {"required": spec.perm})
            body = None
            if spec.body is not None:
                try:
                    raw = await request.json()
                except Exception:
                    raise ApiError(400, "invalid_json", "Request body must be valid JSON.")
                try:
                    body = spec.body.model_validate(raw)
                except ValidationError as e:
                    raise ApiError(422, "validation_error", "Some fields are invalid.",
                                   [{"field": ".".join(str(x) for x in er["loc"]), "message": er["msg"]} for er in e.errors()])
            query = None
            if spec.query is not None:
                try:
                    query = spec.query.model_validate(dict(request.query_params))
                except ValidationError as e:
                    raise ApiError(422, "validation_error", "Some query parameters are invalid.",
                                   [{"field": ".".join(str(x) for x in er["loc"]), "message": er["msg"]} for er in e.errors()])
            ctx = Ctx(request=request, principal=principal, body=body, query=query, path=dict(request.path_params), ip=ip,
                      user_agent=request.headers.get("user-agent", "")[:300])
            if spec.upload:
                ctx.upload = await _receive_upload(request)
            try:
                result = await run_in_threadpool(spec.handler, ctx)
            finally:
                if ctx.upload and os.path.exists(ctx.upload["path"]):
                    os.remove(ctx.upload["path"])             # handlers move what they keep
            if isinstance(result, Response):
                resp = result
            else:
                resp = JSONResponse(result if result is not None else {"ok": True}, status_code=spec.status)
            for name, value, kw in ctx.cookies_out:
                resp.set_cookie(name, value, secure=settings.cookie_secure, samesite="lax", path="/", **kw)
            for name in ctx.cookies_clear:
                resp.delete_cookie(name, path="/")
        except ApiError as e:
            resp = error_response(e.status, e.code, e.message, e.details)
        except Exception as e:  # pragma: no cover
            import traceback
            traceback.print_exc()
            resp = error_response(500, "internal_error", "Something went wrong on the server. The error has been logged.",
                                  {"request_id": rid} if not settings.is_dev else {"request_id": rid, "exception": repr(e)})
        resp.headers["x-request-id"] = rid
        resp.headers["server-timing"] = f"app;dur={(time.perf_counter() - t0) * 1000:.1f}"
        return resp

    return endpoint


def starlette_routes(prefix: str = "/api/v1") -> list[Route]:
    grouped: dict[str, dict[str, RouteSpec]] = {}
    for s in ROUTES:
        grouped.setdefault(s.path, {})[s.method] = s
    out = []
    for path, methods in grouped.items():
        handlers = {m: _make_endpoint(s) for m, s in methods.items()}

        async def dispatch(request: Request, _h=handlers):
            h = _h.get(request.method)
            if h is None:
                return error_response(405, "method_not_allowed", "Method not allowed.")
            return await h(request)
        out.append(Route(prefix + path, dispatch, methods=list(methods)))
    return out


# ---------------------------------------------------------------- pagination helpers
class Page(BaseModel):
    page: int = 1
    page_size: int = 25

    def bounds(self):
        size = max(1, min(self.page_size, 200))
        page = max(1, self.page)
        return size, (page - 1) * size


def paged(items: list, total: int, page: int, size: int) -> dict:
    return {"items": items, "total": total, "page": page, "page_size": size, "pages": max(1, -(-total // size))}


# ---------------------------------------------------------------- OpenAPI
def openapi_spec() -> dict:
    paths: dict = {}
    schemas: dict = {}

    def ref(model):
        sch = model.model_json_schema(ref_template="#/components/schemas/{model}")
        for k, v in sch.pop("$defs", {}).items():
            schemas[k] = v
        schemas[model.__name__] = sch
        return {"$ref": f"#/components/schemas/{model.__name__}"}

    for s in ROUTES:
        p = "/api/v1" + s.path
        op = {"summary": s.summary, "tags": s.tags or ["misc"], "responses": {
            str(s.status): {"description": "Success"},
            "401": {"description": "Not signed in"}, "403": {"description": "Forbidden / CSRF"}, "422": {"description": "Validation error"}}}
        params = []
        import re
        for name in re.findall(r"{(\w+)}", s.path):
            params.append({"name": name, "in": "path", "required": True, "schema": {"type": "string"}})
        if s.query:
            for name, f in s.query.model_fields.items():
                params.append({"name": name, "in": "query", "required": f.is_required(), "schema": {"type": "string"}, "description": f.description or ""})
        if params:
            op["parameters"] = params
        if s.body:
            op["requestBody"] = {"required": True, "content": {"application/json": {"schema": ref(s.body)}}}
        sec = []
        if s.auth:
            sec = [{"sessionCookie": []}]
        op["security"] = sec
        if s.perm:
            op["description"] = f"Requires permission `{s.perm}`."
        paths.setdefault(p, {})[s.method.lower()] = op
    return {
        "openapi": "3.1.0",
        "info": {"title": "FasalVerify AI API", "version": "1.0.0-phase1",
                 "description": "Agricultural intelligence platform API. Mutating requests require the X-CSRF-Token header."},
        "paths": paths,
        "components": {"schemas": schemas, "securitySchemes": {"sessionCookie": {"type": "apiKey", "in": "cookie", "name": SESSION_COOKIE}}},
    }
