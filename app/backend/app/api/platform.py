"""Generic platform API: projects, readiness, pipelines, Model Studio, verification cases, agents, approvals, reports."""
from __future__ import annotations

import shutil
from datetime import date
from pathlib import Path
from typing import Literal, Optional

from pydantic import BaseModel, Field
from starlette.responses import FileResponse

from .. import audit
from ..db import db, dumps, loads
from ..http import ApiError, Ctx, route
from ..services import agents as AG
from ..services import geodata as G
from ..services import greenness as GR
from ..services import ml as ML
from ..services import pipelines as PL  # noqa: F401  (registers pipelines)
from ..services import platform as P
from ..services import templates as TPL
from ..util import new_id, now_iso
from .projects import EDIT_MAP, MANAGE, ROLES, _membership, _require

ID = r"^[A-Za-z0-9_\-]{3,64}$"
APPROVE = {"owner", "admin", "agri_officer"}
FIELD = {"owner", "admin", "agri_officer", "field_officer"}


def _project(ctx: Ctx, pid: str, edit: bool = False, roles: set | None = None):
    p = db.one("SELECT * FROM projects WHERE id=:id", {"id": pid})
    if not p:
        raise ApiError(404, "not_found", "Project not found.")
    w, m = _membership(ctx, p["workspace_id"])
    if edit or roles:
        _require(m, roles or EDIT_MAP, "change this project")
        if p["status"] == "archived" or w["status"] == "archived":
            raise ApiError(409, "archived", "This project or its workspace is archived. Restore it to make changes.")
    return p, w, m


# ============================================================================================ templates & projects
@route("GET", "/platform/templates", tags=["platform"], summary="Project categories and workflow templates")
def get_templates(ctx: Ctx):
    return TPL.templates_payload()


class ProjectIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    description: Optional[str] = Field(default=None, max_length=1000)
    category: str = Field(min_length=2, max_length=40)
    template: Optional[str] = Field(default=None, max_length=60)


class ProjectPatch(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    description: Optional[str] = Field(default=None, max_length=1000)
    status: Optional[Literal["active", "archived"]] = None
    settings: Optional[dict] = None
    state: Optional[dict] = None


@route("GET", "/workspaces/{wid}/projects", tags=["platform"], summary="Projects in a workspace")
def list_projects(ctx: Ctx):
    _, m = _membership(ctx, ctx.path["wid"])
    rows = db.all("SELECT * FROM projects WHERE workspace_id=:w ORDER BY status, created_at", {"w": ctx.path["wid"]})
    return {"items": [{**P.project_payload(r), "my_role": m["role"], "my_role_label": ROLES.get(m["role"], m["role"])} for r in rows]}


@route("POST", "/workspaces/{wid}/projects", body=ProjectIn, status=201, tags=["platform"], summary="Create a project from a template")
def create_project(ctx: Ctx):
    w, m = _membership(ctx, ctx.path["wid"])
    _require(m, EDIT_MAP, "create projects")
    if w["status"] == "archived":
        raise ApiError(409, "archived", "This workspace is archived.")
    b = ctx.body
    if b.category not in {c["key"] for c in TPL.CATEGORIES}:
        raise ApiError(422, "validation_error", "Unknown project category.")
    tpl = b.template or TPL.DEFAULT_FOR_CATEGORY.get(b.category, "generic_geospatial")
    if tpl not in TPL.TEMPLATES:
        raise ApiError(422, "validation_error", "Unknown workflow template.")
    if db.scalar("SELECT COUNT(*) AS n FROM projects WHERE workspace_id=:w AND lower(name)=lower(:n) AND status='active'", {"w": w["id"], "n": b.name.strip()}):
        raise ApiError(409, "duplicate", "A project with this name already exists in the workspace.")
    p = P.create_project(w["id"], ctx.user.id, b.name.strip(), (b.description or "").strip() or None, b.category, tpl)
    audit.record("project.created", "data", actor=ctx.user, entity_type="project", entity_id=p["id"], ip=ctx.ip,
                 detail={"workspace_id": w["id"], "template": tpl, "category": b.category})
    return {**P.project_payload(p), "my_role": m["role"], "my_role_label": ROLES.get(m["role"], m["role"])}


@route("GET", "/projects/{pid}", tags=["platform"], summary="Project details and configuration")
def get_project(ctx: Ctx):
    p, _, m = _project(ctx, ctx.path["pid"])
    out = P.project_payload(p)
    out["my_role"] = m["role"]; out["my_role_label"] = ROLES.get(m["role"], m["role"])
    return out


@route("PATCH", "/projects/{pid}", body=ProjectPatch, tags=["platform"], summary="Rename, archive or change settings")
def patch_project(ctx: Ctx):
    p = db.one("SELECT * FROM projects WHERE id=:id", {"id": ctx.path["pid"]})
    if not p:
        raise ApiError(404, "not_found", "Project not found.")
    w, m = _membership(ctx, p["workspace_id"])
    b = ctx.body
    row = {"updated_at": now_iso(), "id": p["id"]}
    if b.state is not None:                                           # workflow position: any member may remember their place
        row["state"] = dumps({**loads(p["state"], {}), **b.state})
    if b.name is not None or b.description is not None or b.settings is not None:
        _require(m, EDIT_MAP, "change this project")
        if b.name is not None:
            row["name"] = b.name.strip()
        if b.description is not None:
            row["description"] = b.description.strip() or None
        if b.settings is not None:
            row["settings"] = dumps({**loads(p["settings"], {}), **b.settings})
    if b.status is not None:
        _require(m, MANAGE | {"agri_officer", "gis_analyst", "data_analyst"}, "archive projects")
        row["status"] = b.status
    sets = ", ".join(f"{k}=:{k}" for k in row if k != "id")
    db.execute(f"UPDATE projects SET {sets} WHERE id=:id", row)
    if b.status or b.settings is not None or b.name:
        audit.record("project.updated", "data", actor=ctx.user, entity_type="project", entity_id=p["id"], ip=ctx.ip,
                     detail={k: v for k, v in b.model_dump().items() if v is not None and k != "state"})
    return P.project_payload(db.one("SELECT * FROM projects WHERE id=:id", {"id": p["id"]}))


@route("DELETE", "/projects/{pid}", tags=["platform"], summary="Delete a project and everything in it")
def delete_project(ctx: Ctx):
    p = db.one("SELECT * FROM projects WHERE id=:id", {"id": ctx.path["pid"]})
    if not p:
        raise ApiError(404, "not_found", "Project not found.")
    _, m = _membership(ctx, p["workspace_id"])
    _require(m, MANAGE, "delete projects")
    if db.scalar("SELECT COUNT(*) AS n FROM processing_jobs WHERE project_id=:p AND status IN ('queued','running')", {"p": p["id"]}):
        raise ApiError(409, "job_running", "A job is running in this project. Wait for it to finish first.")
    for d in db.all("SELECT storage_path FROM geo_datasets WHERE project_id=:p", {"p": p["id"]}):
        shutil.rmtree(Path(d["storage_path"]).parent, ignore_errors=True)
    for j in db.all("SELECT id, workspace_id FROM processing_jobs WHERE project_id=:p", {"p": p["id"]}):
        shutil.rmtree(G.job_dir(j["workspace_id"], j["id"]), ignore_errors=True)
    for t in ("geo_datasets", "aois", "processing_jobs", "processing_presets"):
        db.execute(f"DELETE FROM {t} WHERE project_id=:p", {"p": p["id"]})
    for t in ("project_cases", "project_verification_runs", "project_agent_runs", "project_approvals", "project_reports", "project_models"):
        db.execute(f"DELETE FROM {t} WHERE project_id=:p", {"p": p["id"]})
    db.execute("DELETE FROM projects WHERE id=:p", {"p": p["id"]})
    audit.record("project.deleted", "data", actor=ctx.user, entity_type="project", entity_id=p["id"], ip=ctx.ip, detail={"name": p["name"]})
    return {"ok": True}


@route("GET", "/projects/{pid}/status", tags=["platform"], summary="Workflow stages with real completion checks")
def project_status(ctx: Ctx):
    p, _, _ = _project(ctx, ctx.path["pid"])
    return P.project_status(p)


@route("GET", "/projects/{pid}/readiness", tags=["platform"], summary="Dataset roles, validation and readiness")
def project_readiness(ctx: Ctx):
    p, _, _ = _project(ctx, ctx.path["pid"])
    return P.readiness(p)


class RoleIn(BaseModel):
    role: Optional[str] = Field(default=None, max_length=40)


@route("PUT", "/projects/{pid}/datasets/{did}/role", body=RoleIn, tags=["platform"], summary="Assign a dataset to a project role")
def set_role(ctx: Ctx):
    p, _, _ = _project(ctx, ctx.path["pid"], edit=True)
    d = db.one("SELECT * FROM geo_datasets WHERE id=:id AND project_id=:p", {"id": ctx.path["did"], "p": p["id"]})
    if not d:
        raise ApiError(404, "not_found", "Dataset not found in this project.")
    role = ctx.body.role
    roles = {r["key"]: r for r in loads(p["config"], {}).get("dataset_roles", [])}
    if role is not None:
        if role not in roles:
            raise ApiError(422, "validation_error", "Unknown role for this project.")
        if roles[role].get("category") and roles[role]["category"] != d["category"]:
            raise ApiError(422, "wrong_category", f"{roles[role]['label']} needs a {roles[role]['category']} dataset; this is a {d['category']}.")
        if d["status"] != "ready":
            raise ApiError(422, "not_ready", "Only validated datasets can be assigned to a role.")
    db.execute("UPDATE geo_datasets SET role=:r, updated_at=:t WHERE id=:id", {"r": role, "t": now_iso(), "id": d["id"]})
    audit.record("dataset.role", "data", actor=ctx.user, entity_type="dataset", entity_id=d["id"], ip=ctx.ip, detail={"project": p["id"], "role": role})
    return G.dataset_payload(db.one("SELECT * FROM geo_datasets WHERE id=:id", {"id": d["id"]}))


# ============================================================================================ pipelines
class StackIn(BaseModel):
    dataset_ids: list[str] = Field(min_length=2, max_length=30)
    name: str = Field(default="Stacked scene", min_length=1, max_length=120)
    band_names: Optional[list[str]] = None
    role: Optional[str] = Field(default=None, max_length=40)


class FeaturesIn(BaseModel):
    aoi_id: str = Field(pattern=ID)
    parcels_dataset_id: str = Field(pattern=ID)
    raster_ids: list[str] = Field(min_length=1, max_length=40)
    weather_dataset_id: Optional[str] = Field(default=None, pattern=ID)
    soil_ids: list[str] = Field(default_factory=list, max_length=10)
    id_field: Optional[str] = Field(default=None, max_length=60)


class TrainIn(BaseModel):
    task: str = Field(min_length=2, max_length=40)
    features_job_id: str = Field(pattern=ID)
    labels_dataset_id: str = Field(pattern=ID)
    label_column: str = Field(min_length=1, max_length=80)
    algorithm: Literal["random_forest", "gradient_boosting"] = "random_forest"
    params: dict = Field(default_factory=dict)
    features: Optional[list[str]] = None
    name: Optional[str] = Field(default=None, max_length=80)
    min_valid_fraction: float = Field(default=0.6, ge=0, le=1)


class PredictIn(BaseModel):
    features_job_id: str = Field(pattern=ID)
    model_ids: dict
    min_valid_fraction: float = Field(default=0.6, ge=0, le=1)


class VerifyIn(BaseModel):
    predict_job_id: str = Field(pattern=ID)
    dcs_dataset_id: str = Field(pattern=ID)
    crop_mapping: dict = Field(default_factory=dict)
    thresholds: dict = Field(default_factory=dict)


class GreennessIn(BaseModel):
    features_job_id: str = Field(pattern=ID)
    image_date: date


ALLOWED_PARAMS = {"random_forest": {"n_estimators": (10, 1000), "max_depth": (1, 64), "min_samples_leaf": (1, 50)},
                  "gradient_boosting": {"max_iter": (10, 1000), "learning_rate": (0.001, 1.0), "max_depth": (1, 64), "l2_regularization": (0.0, 10.0)}}


def _new_job(ctx, p, kind, cfg, label, aoi=None):
    if db.scalar("SELECT COUNT(*) AS n FROM processing_jobs WHERE project_id=:p AND kind=:k AND status IN ('queued','running')", {"p": p["id"], "k": kind}):
        raise ApiError(409, "job_running", "The same kind of job is already running in this project.")
    jid = new_id("job")
    db.insert("processing_jobs", {"id": jid, "workspace_id": p["workspace_id"], "project_id": p["id"], "kind": kind, "label": label,
                                  "aoi_id": aoi["id"] if aoi else "", "aoi_snapshot": dumps(aoi and {"id": aoi["id"], "name": aoi["name"],
                                  "geometry": loads(aoi["geometry"], None), "area_m2": aoi["area_m2"], "bbox": loads(aoi["bbox"], None)} or {}),
                                  "config": dumps(cfg), "status": "queued", "stage": None, "progress": 0,
                                  "stages": dumps([{"key": k, "label": l, "status": "pending"} for k, l in G.PIPELINES[kind][0]]),
                                  "logs": "[]", "outputs": "[]", "summary": "{}", "warnings": "[]", "error": None, "cancel_requested": 0,
                                  "created_by": ctx.user.id, "created_at": now_iso(), "started_at": None, "finished_at": None})
    audit.record(f"pipeline.{kind}", "data", actor=ctx.user, entity_type="job", entity_id=jid, ip=ctx.ip, detail={"project": p["id"], "config": cfg})
    G.submit(jid)
    return G.job_payload(db.one("SELECT * FROM processing_jobs WHERE id=:id", {"id": jid}))


def _own_datasets(p, ids):
    ids = [i for i in ids if i]
    if not ids:
        return
    n = db.scalar(f"SELECT COUNT(*) AS n FROM geo_datasets WHERE project_id=:p AND status='ready' AND id IN ({','.join(':d' + str(i) for i in range(len(ids)))})",
                  {"p": p["id"], **{f"d{i}": x for i, x in enumerate(ids)}})
    if n != len(set(ids)):
        raise ApiError(422, "validation_error", "Every dataset must belong to this project and be validated.")


@route("POST", "/projects/{pid}/pipelines/stack", body=StackIn, status=201, tags=["pipelines"], summary="Stack single-band rasters on one grid into a scene")
def pipe_stack(ctx: Ctx):
    p, _, _ = _project(ctx, ctx.path["pid"], edit=True)
    _own_datasets(p, ctx.body.dataset_ids)
    return _new_job(ctx, p, "stack", ctx.body.model_dump(), f"Stack {len(ctx.body.dataset_ids)} bands")


@route("POST", "/projects/{pid}/pipelines/parcel-features", body=FeaturesIn, status=201, tags=["pipelines"], summary="Parcel-level feature engineering inside a confirmed AOI")
def pipe_features(ctx: Ctx):
    p, _, _ = _project(ctx, ctx.path["pid"], edit=True)
    b = ctx.body
    a = db.one("SELECT * FROM aois WHERE id=:id AND project_id=:p", {"id": b.aoi_id, "p": p["id"]})
    if not a:
        raise ApiError(422, "validation_error", "Choose an area of interest from this project.")
    if not a["confirmed"]:
        raise ApiError(422, "aoi_not_confirmed", "Confirm the area of interest before processing.")
    _own_datasets(p, [b.parcels_dataset_id, *b.raster_ids, b.weather_dataset_id, *b.soil_ids])
    return _new_job(ctx, p, "parcel_features", b.model_dump(), "Parcel feature engineering", a)


@route("POST", "/projects/{pid}/pipelines/train", body=TrainIn, status=201, tags=["models"], summary="Train a model version (spatial cross-validation)")
def pipe_train(ctx: Ctx):
    p, _, _ = _project(ctx, ctx.path["pid"], edit=True)
    b = ctx.body
    tasks = {t["task"] for t in loads(p["config"], {}).get("modules", {}).get("models", [])} | {"custom"}
    if b.task not in tasks:
        raise ApiError(422, "validation_error", f"This project trains: {', '.join(sorted(tasks))}.")
    allowed = ALLOWED_PARAMS[b.algorithm]
    params = {}
    for k, v in (b.params or {}).items():
        if k not in allowed:
            raise ApiError(422, "validation_error", f"Unknown parameter {k}.")
        if v is not None:
            lo, hi = allowed[k]
            if not (lo <= float(v) <= hi):
                raise ApiError(422, "validation_error", f"{k} must be between {lo} and {hi}.")
            params[k] = int(v) if isinstance(lo, int) and float(v).is_integer() else float(v)
        else:
            params[k] = None
    _own_datasets(p, [b.labels_dataset_id])
    cfg = {**b.model_dump(), "params": params}
    return _new_job(ctx, p, "train", cfg, f"Train {b.task.replace('_', ' ')} ({ML.ALGORITHMS[b.algorithm]})")


@route("POST", "/projects/{pid}/pipelines/predict", body=PredictIn, status=201, tags=["models"], summary="Run approved models over all parcels")
def pipe_predict(ctx: Ctx):
    p, _, _ = _project(ctx, ctx.path["pid"], edit=True)
    for mid in ctx.body.model_ids.values():
        m = db.one("SELECT status FROM project_models WHERE id=:id AND project_id=:p", {"id": mid, "p": p["id"]})
        if not m:
            raise ApiError(422, "validation_error", "Choose models from this project.")
        if m["status"] != "approved":
            raise ApiError(422, "model_not_approved", "Only approved model versions can produce estimates.")
    return _new_job(ctx, p, "predict", ctx.body.model_dump(), "Crop intelligence predictions")


@route("POST", "/projects/{pid}/pipelines/verify", body=VerifyIn, status=201, tags=["verification"], summary="Compare estimates with DCS declarations")
def pipe_verify(ctx: Ctx):
    p, _, _ = _project(ctx, ctx.path["pid"], edit=True)
    _own_datasets(p, [ctx.body.dcs_dataset_id])
    return _new_job(ctx, p, "verify", ctx.body.model_dump(), "DCS verification")


@route("GET", "/projects/{pid}/greenness/options", tags=["pipelines"], summary="Whether leaf area and chlorophyll can be estimated from this project's data")
def greenness_options(ctx: Ctx):
    p, _, _ = _project(ctx, ctx.path["pid"])
    return GR.options(p["id"])


@route("POST", "/projects/{pid}/pipelines/greenness", body=GreennessIn, status=201, tags=["pipelines"], summary="Estimate leaf area and chlorophyll per parcel")
def pipe_greenness(ctx: Ctx):
    p, _, _ = _project(ctx, ctx.path["pid"], edit=True)
    b = ctx.body
    if not db.one("SELECT id FROM processing_jobs WHERE id=:id AND project_id=:p AND kind='parcel_features' AND status='succeeded'", {"id": b.features_job_id, "p": p["id"]}):
        raise ApiError(422, "validation_error", "Choose a finished parcel feature run from this project.")
    if b.image_date > date.today():
        raise ApiError(422, "validation_error", "The image date cannot be in the future.")
    return _new_job(ctx, p, "greenness", {"features_job_id": b.features_job_id, "image_date": b.image_date.isoformat()}, "Leaf area and chlorophyll")


@route("GET", "/projects/{pid}/jobs", tags=["pipelines"], summary="Jobs in a project (optionally by kind)")
def project_jobs(ctx: Ctx):
    p, _, _ = _project(ctx, ctx.path["pid"])
    kind = ctx.request.query_params.get("kind")
    rows = db.all("SELECT * FROM processing_jobs WHERE project_id=:p" + (" AND kind=:k" if kind else "") + " ORDER BY created_at DESC LIMIT 100",
                  {"p": p["id"], "k": kind})
    out = []
    for r in rows:
        j = G.job_payload(r); j.pop("logs", None); out.append(j)
    return {"items": out}


@route("POST", "/jobs/{jid}/retry", status=201, tags=["pipelines"], summary="Run a failed or cancelled job again with the same configuration")
def retry_job(ctx: Ctx):
    j = db.one("SELECT * FROM processing_jobs WHERE id=:id", {"id": ctx.path["jid"]})
    if not j or not j.get("project_id"):
        raise ApiError(404, "not_found", "Job not found.")
    p, _, _ = _project(ctx, j["project_id"], edit=True)
    if j["status"] not in ("failed", "cancelled"):
        raise ApiError(409, "not_failed", "Only failed or cancelled jobs can be retried.")
    aoi = db.one("SELECT * FROM aois WHERE id=:id", {"id": j["aoi_id"]}) if j["aoi_id"] else None
    if j["kind"] == "aoi_processing":
        raise ApiError(409, "use_workflow", "Start AOI processing again from the map workflow.")
    return _new_job(ctx, p, j["kind"], loads(j["config"], {}), (j.get("label") or j["kind"]) + " (retry)", aoi)


@route("GET", "/jobs/{jid}/table", tags=["pipelines"], summary="Rows of a job's CSV output (paged)")
def job_table(ctx: Ctx):
    j = db.one("SELECT * FROM processing_jobs WHERE id=:id", {"id": ctx.path["jid"]})
    if not j:
        raise ApiError(404, "not_found", "Job not found.")
    _membership(ctx, j["workspace_id"])
    role = ctx.request.query_params.get("role") or ""
    o = next((o for o in loads(j["outputs"], []) if o["role"] == role and o["file"].endswith(".csv")), None)
    if not o:
        raise ApiError(404, "not_found", "That table is not available.")
    header, rows = ML.read_features(o["path"])
    off = int(ctx.request.query_params.get("offset", 0)); lim = min(500, int(ctx.request.query_params.get("limit", 100)))
    q = (ctx.request.query_params.get("q") or "").lower()
    if q:
        rows = [r for r in rows if any(q in str(v).lower() for v in r.values())]
    return {"columns": header, "total": len(rows), "rows": rows[off:off + lim]}


@route("GET", "/jobs/{jid}/prediction-summary", tags=["intelligence"], summary="Crop area, confidence and health summary of a prediction run")
def prediction_summary(ctx: Ctx):
    j = db.one("SELECT * FROM processing_jobs WHERE id=:id AND kind='predict'", {"id": ctx.path["jid"]})
    if not j:
        raise ApiError(404, "not_found", "Prediction run not found.")
    _project(ctx, j["project_id"])
    try:
        return AG.prediction_summary(j["project_id"], j["id"])
    except ValueError as e:
        raise ApiError(404, "not_found", str(e))


# ============================================================================================ Model Studio
def _model_payload(m: dict, full: bool = True) -> dict:
    out = {k: m[k] for k in ("id", "project_id", "name", "version", "task", "algorithm", "status", "label_column", "sha256", "job_id",
                             "created_by", "created_at", "decided_by", "decided_at", "decision_note")}
    out["algorithm_label"] = ML.ALGORITHMS.get(m["algorithm"], m["algorithm"])
    out["classes"] = loads(m["classes"], []); out["params"] = loads(m["params"], {})
    mt = loads(m["metrics"], {}); tr = loads(m["training"], {})
    out["metrics"] = mt if full else {k: mt.get(k) for k in ("accuracy", "balanced_accuracy", "macro_f1", "kappa", "cv")}
    out["training"] = tr if full else {k: tr.get(k) for k in ("used", "synthetic_labels", "labels_name", "spatial_blocks")}
    out["features"] = loads(m["features"], []) if full else len(loads(m["features"], []))
    names = {u["id"]: u["full_name"] or u["email"] for u in db.all("SELECT id, email, full_name FROM users WHERE id IN (:a, :b)",
                                                                       {"a": m["created_by"] or "", "b": m["decided_by"] or ""})} if True else {}
    out["created_by_name"] = names.get(m["created_by"]); out["decided_by_name"] = names.get(m["decided_by"])
    return out


@route("GET", "/projects/{pid}/models", tags=["models"], summary="Model registry for a project")
def list_models(ctx: Ctx):
    p, _, _ = _project(ctx, ctx.path["pid"])
    rows = db.all("SELECT * FROM project_models WHERE project_id=:p ORDER BY task, version DESC", {"p": p["id"]})
    return {"items": [_model_payload(r, full=False) for r in rows], "algorithms": ML.ALGORITHMS, "defaults": ML.DEFAULT_PARAMS,
            "tasks": loads(p["config"], {}).get("modules", {}).get("models", [])}


@route("GET", "/models/{mid}", tags=["models"], summary="Model card: metrics, confusion matrix, feature importance, lineage")
def get_model(ctx: Ctx):
    m = db.one("SELECT * FROM project_models WHERE id=:id", {"id": ctx.path["mid"]})
    if not m:
        raise ApiError(404, "not_found", "Model not found.")
    _project(ctx, m["project_id"])
    return _model_payload(m)


class DecisionIn(BaseModel):
    decision: Literal["approve", "reject", "retire"]
    note: Optional[str] = Field(default=None, max_length=1000)


@route("POST", "/models/{mid}/decision", body=DecisionIn, tags=["models"], summary="Approve, reject or retire a model version (human decision)")
def decide_model(ctx: Ctx):
    m = db.one("SELECT * FROM project_models WHERE id=:id", {"id": ctx.path["mid"]})
    if not m:
        raise ApiError(404, "not_found", "Model not found.")
    p, _, mem = _project(ctx, m["project_id"], roles=APPROVE)
    d = ctx.body.decision
    if d == "approve":
        if m["status"] != "trained":
            raise ApiError(409, "invalid_state", "Only newly trained versions can be approved.")
        if not (ctx.body.note or "").strip():
            raise ApiError(422, "validation_error", "Add a short note explaining the approval (e.g. which metrics you reviewed).")
        db.execute("UPDATE project_models SET status='retired' WHERE project_id=:p AND task=:t AND status='approved'", {"p": p["id"], "t": m["task"]})
        status = "approved"
    elif d == "reject":
        if m["status"] != "trained":
            raise ApiError(409, "invalid_state", "Only newly trained versions can be rejected.")
        status = "rejected"
    else:
        if m["status"] != "approved":
            raise ApiError(409, "invalid_state", "Only the approved version can be retired.")
        status = "retired"
    db.execute("UPDATE project_models SET status=:s, decided_by=:u, decided_at=:t, decision_note=:n WHERE id=:id",
               {"s": status, "u": ctx.user.id, "t": now_iso(), "n": (ctx.body.note or "").strip() or None, "id": m["id"]})
    audit.record(f"model.{d}", "governance", actor=ctx.user, entity_type="model", entity_id=m["id"], ip=ctx.ip,
                 detail={"project": p["id"], "task": m["task"], "version": m["version"], "self_approved": d == "approve" and m["created_by"] == ctx.user.id,
                         "note": ctx.body.note})
    return _model_payload(db.one("SELECT * FROM project_models WHERE id=:id", {"id": m["id"]}))


@route("GET", "/projects/{pid}/feature-columns", tags=["models"], summary="Feature and label columns available for training")
def feature_columns(ctx: Ctx):
    p, _, _ = _project(ctx, ctx.path["pid"])
    jid = ctx.request.query_params.get("job")
    j = db.one("SELECT * FROM processing_jobs WHERE id=:id AND project_id=:p", {"id": jid, "p": p["id"]}) if jid else \
        db.one("SELECT * FROM processing_jobs WHERE project_id=:p AND kind='parcel_features' AND status='succeeded' ORDER BY finished_at DESC LIMIT 1", {"p": p["id"]})
    if not j:
        return {"job_id": None, "features": []}
    s = loads(j["summary"], {})
    return {"job_id": j["id"], "features": s.get("features", []), "parcels": s.get("parcels"), "finished_at": j["finished_at"]}


# ============================================================================================ verification
@route("GET", "/projects/{pid}/verification", tags=["verification"], summary="Verification runs")
def list_verification(ctx: Ctx):
    p, _, _ = _project(ctx, ctx.path["pid"])
    rows = db.all("SELECT * FROM project_verification_runs WHERE project_id=:p ORDER BY created_at DESC", {"p": p["id"]})
    return {"items": [{"id": r["id"], "job_id": r["job_id"], "created_at": r["created_at"], "summary": loads(r["summary"], {}),
                       "thresholds": loads(r["thresholds"], {}), "models": loads(r["model_ids"], {})} for r in rows]}


def _case_payload(c):
    return {"id": c["id"], "parcel_id": c["parcel_id"], "dcs_id": c["dcs_id"], "outcome": c["outcome"], "reasons": loads(c["reasons"], []),
            "evidence": loads(c["evidence"], {}), "confidence": c["confidence"], "priority": c["priority"], "status": c["status"],
            "officer_outcome": c["officer_outcome"], "officer_note": c["officer_note"], "decided_at": c["decided_at"], "updated_at": c["updated_at"]}


@route("GET", "/verification/{rid}/cases", tags=["verification"], summary="Cases of a verification run (filter by outcome/status)")
def list_cases(ctx: Ctx):
    r = db.one("SELECT * FROM project_verification_runs WHERE id=:id", {"id": ctx.path["rid"]})
    if not r:
        raise ApiError(404, "not_found", "Verification run not found.")
    _project(ctx, r["project_id"])
    qp = ctx.request.query_params
    where = ["run_id=:r"]; params = {"r": r["id"]}
    if qp.get("outcome"):
        where.append("outcome=:o"); params["o"] = qp["outcome"]
    if qp.get("status"):
        where.append("status=:s"); params["s"] = qp["status"]
    if qp.get("q"):
        where.append("(parcel_id LIKE :q OR dcs_id LIKE :q)"); params["q"] = f"%{qp['q']}%"
    total = db.scalar(f"SELECT COUNT(*) AS n FROM project_cases WHERE {' AND '.join(where)}", params)
    lim = min(500, int(qp.get("limit", 50))); off = int(qp.get("offset", 0))
    rows = db.all(f"SELECT * FROM project_cases WHERE {' AND '.join(where)} ORDER BY priority DESC, parcel_id LIMIT {lim} OFFSET {off}", params)
    return {"total": total, "items": [_case_payload(c) for c in rows]}


@route("GET", "/verification/{rid}/map.geojson", tags=["verification"], summary="Parcels with their verification outcome for the map")
def cases_geojson(ctx: Ctx):
    import json
    r = db.one("SELECT * FROM project_verification_runs WHERE id=:id", {"id": ctx.path["rid"]})
    if not r:
        raise ApiError(404, "not_found", "Verification run not found.")
    _project(ctx, r["project_id"])
    pj = db.one("SELECT * FROM processing_jobs WHERE id=:id", {"id": loads(r["summary"], {}).get("predict_job_id")})
    o = next((o for o in loads(pj["outputs"], []) if o["role"] == "map"), None) if pj else None
    if not o:
        raise ApiError(404, "not_found", "Map layer not available.")
    fc = json.load(open(o["path"]))
    cases = {c["parcel_id"]: c for c in db.all("SELECT parcel_id, outcome, status, id, evidence FROM project_cases WHERE run_id=:r", {"r": r["id"]})}
    for f in fc["features"]:
        c = cases.get(str(f["properties"].get("parcel_id")))
        ev = loads(c["evidence"], {}) if c else {}
        # Village comes from the DCS record (its "village" column); blank when the DCS file has none.
        f["properties"]["village"] = ev.get("village") or None
        f["properties"]["outcome"] = c["outcome"] if c else "no_record"
        f["properties"]["case_status"] = c["status"] if c else None
        f["properties"]["case_id"] = c["id"] if c else None
    return fc


class CaseUpdate(BaseModel):
    action: Literal["observe", "decide", "reopen"]
    observed_crop: Optional[str] = Field(default=None, max_length=80)
    officer_outcome: Optional[Literal["declaration_consistent", "declaration_differs", "inconclusive_in_field", "not_accessible"]] = None
    note: Optional[str] = Field(default=None, max_length=1000)


@route("POST", "/cases/{cid}", body=CaseUpdate, tags=["verification"], summary="Record a field observation or an officer decision")
def update_case(ctx: Ctx):
    c = db.one("SELECT * FROM project_cases WHERE id=:id", {"id": ctx.path["cid"]})
    if not c:
        raise ApiError(404, "not_found", "Case not found.")
    b = ctx.body
    if b.action == "observe":
        p, _, _ = _project(ctx, c["project_id"], roles=FIELD)
        if c["status"] not in ("field_assigned", "observed"):
            raise ApiError(409, "not_assigned", "Field observations can be recorded only for parcels on an approved worklist.")
        ev = loads(c["evidence"], {}); ev["field_observation"] = {"crop": b.observed_crop, "note": b.note, "by": ctx.user.id, "at": now_iso()}
        db.execute("UPDATE project_cases SET status='observed', evidence=:e, updated_at=:t WHERE id=:id", {"e": dumps(ev), "t": now_iso(), "id": c["id"]})
    elif b.action == "decide":
        p, _, _ = _project(ctx, c["project_id"], roles=APPROVE)
        if not b.officer_outcome:
            raise ApiError(422, "validation_error", "Choose the case outcome.")
        db.execute("UPDATE project_cases SET status='closed', officer_outcome=:o, officer_note=:n, decided_by=:u, decided_at=:t, updated_at=:t WHERE id=:id",
                   {"o": b.officer_outcome, "n": b.note, "u": ctx.user.id, "t": now_iso(), "id": c["id"]})
    else:
        p, _, _ = _project(ctx, c["project_id"], roles=APPROVE)
        db.execute("UPDATE project_cases SET status='open', updated_at=:t WHERE id=:id", {"t": now_iso(), "id": c["id"]})
    audit.record(f"case.{b.action}", "governance", actor=ctx.user, entity_type="case", entity_id=c["id"], ip=ctx.ip, detail=b.model_dump())
    return _case_payload(db.one("SELECT * FROM project_cases WHERE id=:id", {"id": c["id"]}))


# ============================================================================================ agents
@route("GET", "/platform/agents", tags=["agents"], summary="Agent definitions, tools and sequence")
def agent_definitions(ctx: Ctx):
    return {"agents": [{"key": k, **v} for k, v in AG.AGENTS.items()], "sequence": AG.SEQUENCE, "tools": AG.TOOL_TITLES,
            "approver_roles": AG.APPROVER_ROLES}


class AgentRunIn(BaseModel):
    goal: str = Field(default="Prepare crop intelligence, reconcile DCS records and draft the field worklist and report.", max_length=300)
    max_parcels: int = Field(default=25, ge=1, le=200)
    refresh_predictions: bool = False
    refresh_verification: bool = False


def _run_payload(r, steps: bool = False):
    out = {k: r[k] for k in ("id", "project_id", "goal", "status", "current_agent", "error", "started_by", "created_at", "finished_at")}
    st = loads(r["state"], {})
    out["done"] = st.get("done", []); out["outputs"] = st.get("outputs", {}); out["options"] = st.get("options", {})
    if steps:
        out["steps"] = [{"id": s["id"], "seq": s["seq"], "agent": s["agent"], "kind": s["kind"], "tool": s["tool"], "title": s["title"],
                         "input": loads(s["input"], {}), "output": loads(s["output"], {}), "evidence": loads(s["evidence"], []),
                         "output_sha256": s["output_sha256"], "status": s["status"], "attempt": s["attempt"], "started_at": s["started_at"],
                         "finished_at": s["finished_at"], "duration_ms": s["duration_ms"], "error": s["error"]}
                        for s in db.all("SELECT * FROM project_agent_steps WHERE run_id=:r ORDER BY seq", {"r": r["id"]})]
    return out


@route("POST", "/projects/{pid}/agent-runs", body=AgentRunIn, status=201, tags=["agents"], summary="Start a supervised agent run")
def start_agent_run(ctx: Ctx):
    p, _, _ = _project(ctx, ctx.path["pid"], roles=AG.RUN_ROLES)
    if loads(p["config"], {}).get("modules", {}).get("agents") is None:
        raise ApiError(422, "no_agents", "This project's workflow has no agent configuration.")
    if db.scalar("SELECT COUNT(*) AS n FROM project_agent_runs WHERE project_id=:p AND status IN ('queued','running','waiting_approval')", {"p": p["id"]}):
        raise ApiError(409, "run_active", "An agent run is already active in this project (it may be waiting for approval).")
    r = AG.start(p, ctx.user, ctx.body.goal, ctx.body.model_dump(exclude={"goal"}))
    return _run_payload(r)


@route("GET", "/projects/{pid}/agent-runs", tags=["agents"], summary="Agent runs in a project")
def list_agent_runs(ctx: Ctx):
    p, _, _ = _project(ctx, ctx.path["pid"])
    return {"items": [_run_payload(r) for r in db.all("SELECT * FROM project_agent_runs WHERE project_id=:p ORDER BY created_at DESC LIMIT 50", {"p": p["id"]})]}


@route("GET", "/agent-runs/{rid}", tags=["agents"], summary="Agent run with its full execution trace")
def get_agent_run(ctx: Ctx):
    r = db.one("SELECT * FROM project_agent_runs WHERE id=:id", {"id": ctx.path["rid"]})
    if not r:
        raise ApiError(404, "not_found", "Agent run not found.")
    _project(ctx, r["project_id"])
    return _run_payload(r, steps=True)


@route("POST", "/agent-runs/{rid}/cancel", tags=["agents"], summary="Cancel a run that is waiting for approval")
def cancel_agent_run(ctx: Ctx):
    r = db.one("SELECT * FROM project_agent_runs WHERE id=:id", {"id": ctx.path["rid"]})
    if not r:
        raise ApiError(404, "not_found", "Agent run not found.")
    _project(ctx, r["project_id"], roles=AG.RUN_ROLES)
    if r["status"] != "waiting_approval":
        raise ApiError(409, "invalid_state", "Only runs waiting for approval can be cancelled.")
    db.execute("UPDATE project_agent_runs SET status='cancelled', finished_at=:t WHERE id=:id", {"t": now_iso(), "id": r["id"]})
    db.execute("UPDATE project_approvals SET status='rejected', decided_by=:u, decided_at=:t, comment='Run cancelled' WHERE run_id=:r AND status='pending'",
               {"u": ctx.user.id, "t": now_iso(), "r": r["id"]})
    db.execute("UPDATE project_cases SET status='open' WHERE status='in_worklist' AND project_id=:p", {"p": r["project_id"]})
    audit.record("agent.run_cancelled", "agents", actor=ctx.user, entity_type="agent_run", entity_id=r["id"], ip=ctx.ip)
    return _run_payload(db.one("SELECT * FROM project_agent_runs WHERE id=:id", {"id": r["id"]}))


# ============================================================================================ approvals
@route("GET", "/projects/{pid}/approvals", tags=["governance"], summary="Approval requests")
def list_approvals(ctx: Ctx):
    p, _, m = _project(ctx, ctx.path["pid"])
    rows = db.all("SELECT * FROM project_approvals WHERE project_id=:p ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, requested_at DESC", {"p": p["id"]})
    return {"can_decide": m["role"] in APPROVE,
            "items": [{"id": a["id"], "run_id": a["run_id"], "kind": a["kind"], "title": a["title"], "subject": loads(a["subject"], {}),
                       "required_roles": loads(a["required_roles"], []), "status": a["status"], "requested_by": a["requested_by"],
                       "requested_at": a["requested_at"], "decided_by": a["decided_by"], "decided_at": a["decided_at"], "comment": a["comment"]} for a in rows]}


class ApprovalIn(BaseModel):
    decision: Literal["approve", "reject"]
    comment: Optional[str] = Field(default=None, max_length=1000)


@route("POST", "/approvals/{aid}", body=ApprovalIn, tags=["governance"], summary="Approve or reject (District Officer or workspace managers)")
def decide_approval(ctx: Ctx):
    a = db.one("SELECT * FROM project_approvals WHERE id=:id", {"id": ctx.path["aid"]})
    if not a:
        raise ApiError(404, "not_found", "Approval request not found.")
    p, _, m = _project(ctx, a["project_id"])
    if m["role"] not in set(loads(a["required_roles"], [])):
        raise ApiError(403, "forbidden", f"Only {', '.join(ROLES.get(r, r) for r in loads(a['required_roles'], []))} can decide this request.")
    if a["status"] != "pending":
        raise ApiError(409, "decided", "This request has already been decided.")
    if ctx.body.decision == "reject" and not (ctx.body.comment or "").strip():
        raise ApiError(422, "validation_error", "Give a reason for the rejection.")
    st = "approved" if ctx.body.decision == "approve" else "rejected"
    db.execute("UPDATE project_approvals SET status=:s, decided_by=:u, decided_at=:t, comment=:c WHERE id=:id",
               {"s": st, "u": ctx.user.id, "t": now_iso(), "c": (ctx.body.comment or "").strip() or None, "id": a["id"]})
    if a["kind"] == "report":
        rid = loads(a["subject"], {}).get("report_id")
        db.execute("UPDATE project_reports SET status=:s, approved_by=:u, approved_at=:t WHERE id=:id",
                   {"s": "approved" if st == "approved" else "rejected", "u": ctx.user.id, "t": now_iso(), "id": rid})
    audit.record(f"approval.{st}", "governance", actor=ctx.user, entity_type="approval", entity_id=a["id"], ip=ctx.ip,
                 detail={"kind": a["kind"], "run": a["run_id"], "comment": ctx.body.comment})
    if a["kind"] == "worklist" and a["run_id"]:
        r = db.one("SELECT status FROM project_agent_runs WHERE id=:id", {"id": a["run_id"]})
        if r and r["status"] == "waiting_approval":
            AG.resume(a["run_id"])
    return {"ok": True, "status": st}


# ============================================================================================ reports
@route("GET", "/projects/{pid}/reports", tags=["reports"], summary="Reports in a project")
def list_reports(ctx: Ctx):
    p, _, _ = _project(ctx, ctx.path["pid"])
    return {"items": [{"id": r["id"], "run_id": r["run_id"], "kind": r["kind"], "title": r["title"], "status": r["status"], "files": loads(r["files"], []),
                       "summary": loads(r["summary"], {}), "created_by": r["created_by"], "created_at": r["created_at"], "approved_by": r["approved_by"],
                       "approved_at": r["approved_at"]} for r in db.all("SELECT * FROM project_reports WHERE project_id=:p ORDER BY created_at DESC", {"p": p["id"]})]}


@route("GET", "/reports/{rid}/files/{name}", tags=["reports"], summary="Download a report file")
def report_file(ctx: Ctx):
    r = db.one("SELECT * FROM project_reports WHERE id=:id", {"id": ctx.path["rid"]})
    if not r:
        raise ApiError(404, "not_found", "Report not found.")
    p, _, _ = _project(ctx, r["project_id"])
    name = ctx.path["name"]
    if name not in {f["file"] for f in loads(r["files"], [])}:
        raise ApiError(404, "not_found", "File not found.")
    path = G.ws_dir(p["workspace_id"]) / "reports" / r["id"] / name
    inline = ctx.request.query_params.get("inline") == "1" and name.endswith(".html")
    media = "text/html; charset=utf-8" if name.endswith(".html") else "text/csv"
    audit.record("report.downloaded", "data", actor=ctx.user, entity_type="report", entity_id=r["id"], ip=ctx.ip, detail={"file": name})
    headers = {"cache-control": "private, no-store"}
    if name.endswith(".html"):          # static report: no scripts, framable only by this app
        headers.update({"X-Frame-Options": "SAMEORIGIN", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'self'; sandbox allow-modals allow-popups"})
    return FileResponse(str(path), media_type=media, filename=None if inline else name, headers=headers)
