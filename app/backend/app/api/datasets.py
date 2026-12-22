"""Workspace datasets, areas of interest and processing jobs."""
from __future__ import annotations

import os
import shutil
from pathlib import Path
from typing import Literal, Optional

from pydantic import BaseModel, Field
from starlette.responses import FileResponse

from .. import audit
from ..db import db, dumps, loads
from ..http import ApiError, Ctx, route
from ..services import geodata as G
from ..util import new_id, now_iso
from .projects import EDIT_MAP, _membership, _require

ID = r"^[A-Za-z0-9_\-]{3,64}$"


def _dataset(ctx: Ctx, did: str, need_edit: bool = False):
    d = db.one("SELECT * FROM geo_datasets WHERE id=:id", {"id": did})
    if not d:
        raise ApiError(404, "not_found", "Dataset not found.")
    w, m = _membership(ctx, d["workspace_id"])
    if need_edit:
        _require(m, EDIT_MAP, "change datasets")
    return d, w, m


def _project_of(ctx: Ctx, wid: str, pid: Optional[str]) -> Optional[str]:
    """Validate an optional project id (query ?project=, header X-Project-Id or body field) against the workspace."""
    pid = pid or ctx.request.query_params.get("project") or ctx.request.headers.get("x-project-id") or None
    if not pid:
        return None
    if not db.scalar("SELECT COUNT(*) AS n FROM projects WHERE id=:p AND workspace_id=:w", {"p": pid, "w": wid}):
        raise ApiError(404, "not_found", "Project not found in this workspace.")
    return pid


def _writable(ctx: Ctx, wid: str):
    w, m = _membership(ctx, wid)
    _require(m, EDIT_MAP, "change this workspace's data")
    if w["status"] == "archived":
        raise ApiError(409, "archived", "This workspace is archived. Restore it to make changes.")
    return w, m


# ================================================================================================== datasets
@route("GET", "/workspaces/{wid}/datasets", tags=["datasets"], summary="Datasets in a workspace")
def list_datasets(ctx: Ctx):
    _membership(ctx, ctx.path["wid"])
    pid = _project_of(ctx, ctx.path["wid"], None)
    rows = db.all("SELECT * FROM geo_datasets WHERE workspace_id=:w" + (" AND project_id=:p" if pid else "") + " ORDER BY created_at",
                  {"w": ctx.path["wid"], "p": pid})
    return {"items": [G.dataset_payload(r) for r in rows]}


@route("POST", "/workspaces/{wid}/datasets", status=201, upload=True, tags=["datasets"],
       summary="Upload a dataset (raw request body; file name in the X-Filename header). It is inspected straight away.")
def upload_dataset(ctx: Ctx):
    w, _ = _writable(ctx, ctx.path["wid"])
    try:
        d = G.store_upload(w["id"], ctx.user.id, ctx.upload, _project_of(ctx, w["id"], None))
    except ValueError as e:
        raise ApiError(422, "unsupported_file", str(e))
    audit.record("dataset.uploaded", "data", actor=ctx.user, entity_type="dataset", entity_id=d["id"], ip=ctx.ip,
                 detail={"workspace_id": w["id"], "filename": d["filename"], "size": d["size_bytes"], "status": d["status"]})
    return G.dataset_payload(d)


@route("GET", "/datasets/{did}", tags=["datasets"], summary="Dataset details")
def get_dataset(ctx: Ctx):
    d, _, _ = _dataset(ctx, ctx.path["did"])
    return G.dataset_payload(d)


class DatasetPatch(BaseModel):
    name: str = Field(min_length=1, max_length=120)


@route("PATCH", "/datasets/{did}", body=DatasetPatch, tags=["datasets"], summary="Rename a dataset")
def patch_dataset(ctx: Ctx):
    d, _, _ = _dataset(ctx, ctx.path["did"], need_edit=True)
    db.execute("UPDATE geo_datasets SET name=:n, updated_at=:t WHERE id=:id", {"n": ctx.body.name.strip(), "t": now_iso(), "id": d["id"]})
    return G.dataset_payload(db.one("SELECT * FROM geo_datasets WHERE id=:id", {"id": d["id"]}))


@route("DELETE", "/datasets/{did}", tags=["datasets"], summary="Delete a dataset and its stored file")
def delete_dataset(ctx: Ctx):
    d, w, _ = _dataset(ctx, ctx.path["did"], need_edit=True)
    busy = db.all("SELECT id, config FROM processing_jobs WHERE workspace_id=:w AND status IN ('queued','running')", {"w": w["id"]})
    if any(d["id"] in loads(j["config"], {}).get("dataset_ids", []) for j in busy):
        raise ApiError(409, "in_use", "This dataset is being processed. Wait for the job to finish or cancel it first.")
    db.execute("DELETE FROM geo_datasets WHERE id=:id", {"id": d["id"]})
    shutil.rmtree(Path(d["storage_path"]).parent, ignore_errors=True)
    audit.record("dataset.deleted", "data", actor=ctx.user, entity_type="dataset", entity_id=d["id"], ip=ctx.ip, detail={"workspace_id": w["id"], "filename": d["filename"]})
    return {"ok": True}


@route("POST", "/datasets/{did}/reinspect", tags=["datasets"], summary="Inspect the file again (for example after installing a codec)")
def reinspect_dataset(ctx: Ctx):
    d, _, _ = _dataset(ctx, ctx.path["did"], need_edit=True)
    G.inspect_dataset(d["id"])
    return G.dataset_payload(db.one("SELECT * FROM geo_datasets WHERE id=:id", {"id": d["id"]}))


def _file(path: Path, media: str, download_name: Optional[str] = None):
    if not path.exists():
        raise ApiError(404, "not_found", "File not found.")
    headers = {"cache-control": "private, max-age=300"}
    return FileResponse(str(path), media_type=media, filename=download_name, headers=headers)


@route("GET", "/datasets/{did}/preview.png", tags=["datasets"], summary="Map preview (Web Mercator PNG)")
def dataset_preview(ctx: Ctx):
    d, _, _ = _dataset(ctx, ctx.path["did"])
    return _file(Path(d["storage_path"]).parent / "preview.png", "image/png")


@route("GET", "/datasets/{did}/features.geojson", tags=["datasets"], summary="Features in WGS 84 for the map")
def dataset_features(ctx: Ctx):
    d, _, _ = _dataset(ctx, ctx.path["did"])
    return _file(Path(d["storage_path"]).parent / "features.geojson", "application/geo+json")


@route("GET", "/datasets/{did}/download", tags=["datasets"], summary="Download the original file, unchanged")
def dataset_download(ctx: Ctx):
    d, _, _ = _dataset(ctx, ctx.path["did"])
    return _file(Path(d["storage_path"]), "application/octet-stream", d["filename"])


# ================================================================================================== AOIs
class AoiIn(BaseModel):
    name: str = Field(default="Area of interest", min_length=1, max_length=80)
    geometry: dict
    source: Literal["polygon", "rectangle", "upload", "circle", "freehand", "extent"] = "polygon"
    project_id: Optional[str] = Field(default=None, pattern=ID)


class AoiPatch(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    geometry: Optional[dict] = None
    confirmed: Optional[bool] = None


class AoiFromDataset(BaseModel):
    dataset_id: str = Field(pattern=ID)
    name: Optional[str] = Field(default=None, max_length=80)
    feature_index: Optional[int] = Field(default=None, ge=0)
    project_id: Optional[str] = Field(default=None, pattern=ID)


def _aoi_values(geom: dict) -> dict:
    from ..geo.vector import VectorError, area_m2, perimeter_m, validate_polygon
    try:
        g = validate_polygon(geom)
    except VectorError as e:
        raise ApiError(422, "invalid_geometry", str(e))
    return {"geometry": dumps(g), "area_m2": area_m2(g), "perimeter_m": perimeter_m(g), "bbox": dumps(G.geom_bbox(g))}


def _aoi(ctx: Ctx, aid: str, edit: bool = False):
    a = db.one("SELECT * FROM aois WHERE id=:id", {"id": aid})
    if not a:
        raise ApiError(404, "not_found", "Area of interest not found.")
    if edit:
        _writable(ctx, a["workspace_id"])
    else:
        _membership(ctx, a["workspace_id"])
    return a


@route("GET", "/workspaces/{wid}/aois", tags=["aois"], summary="Areas of interest in a workspace")
def list_aois(ctx: Ctx):
    _membership(ctx, ctx.path["wid"])
    pid = _project_of(ctx, ctx.path["wid"], None)
    rows = db.all("SELECT * FROM aois WHERE workspace_id=:w" + (" AND project_id=:p" if pid else "") + " ORDER BY created_at", {"w": ctx.path["wid"], "p": pid})
    return {"items": [G.aoi_payload(a) for a in rows]}


@route("POST", "/workspaces/{wid}/aois", body=AoiIn, status=201, tags=["aois"], summary="Save a drawn area of interest (GeoJSON, EPSG:4326)")
def create_aoi(ctx: Ctx):
    w, _ = _writable(ctx, ctx.path["wid"])
    v = _aoi_values(ctx.body.geometry)
    t = now_iso(); aid = new_id("aoi")
    db.insert("aois", {"id": aid, "workspace_id": w["id"], "project_id": _project_of(ctx, w["id"], ctx.body.project_id),
                       "name": ctx.body.name.strip(), "source": ctx.body.source, "source_dataset_id": None,
                       "confirmed": 0, "created_by": ctx.user.id, "created_at": t, "updated_at": t, **v})
    audit.record("aoi.created", "data", actor=ctx.user, entity_type="aoi", entity_id=aid, ip=ctx.ip, detail={"workspace_id": w["id"], "area_m2": v["area_m2"], "source": ctx.body.source})
    return G.aoi_payload(db.one("SELECT * FROM aois WHERE id=:id", {"id": aid}))


@route("POST", "/workspaces/{wid}/aois/from-dataset", body=AoiFromDataset, status=201, tags=["aois"], summary="Use an uploaded boundary as the area of interest")
def aoi_from_dataset(ctx: Ctx):
    import json
    from ..geo.vector import VectorError, union_polygons
    w, _ = _writable(ctx, ctx.path["wid"])
    d = db.one("SELECT * FROM geo_datasets WHERE id=:id AND workspace_id=:w", {"id": ctx.body.dataset_id, "w": w["id"]})
    if not d or d["category"] != "vector" or d["status"] != "ready":
        raise ApiError(422, "not_a_boundary", "Choose an uploaded vector dataset (GeoJSON, GeoPackage or zipped Shapefile) that was read successfully.")
    with open(Path(d["storage_path"]).parent / "features.geojson", encoding="utf-8") as f:
        feats = json.load(f)["features"]
    if ctx.body.feature_index is not None:
        if ctx.body.feature_index >= len(feats):
            raise ApiError(422, "validation_error", "That feature does not exist.")
        feats = [feats[ctx.body.feature_index]]
    try:
        geom = union_polygons(feats)
    except VectorError as e:
        raise ApiError(422, "not_a_boundary", str(e))
    v = _aoi_values(geom)
    t = now_iso(); aid = new_id("aoi")
    db.insert("aois", {"id": aid, "workspace_id": w["id"], "project_id": _project_of(ctx, w["id"], ctx.body.project_id),
                       "name": (ctx.body.name or d["name"]).strip()[:80], "source": "upload", "source_dataset_id": d["id"],
                       "confirmed": 0, "created_by": ctx.user.id, "created_at": t, "updated_at": t, **v})
    audit.record("aoi.created", "data", actor=ctx.user, entity_type="aoi", entity_id=aid, ip=ctx.ip, detail={"workspace_id": w["id"], "area_m2": v["area_m2"], "source": "upload", "dataset_id": d["id"]})
    return G.aoi_payload(db.one("SELECT * FROM aois WHERE id=:id", {"id": aid}))


@route("PATCH", "/aois/{aid}", body=AoiPatch, tags=["aois"], summary="Rename, reshape or confirm an area of interest")
def patch_aoi(ctx: Ctx):
    a = _aoi(ctx, ctx.path["aid"], edit=True)
    b = ctx.body
    row = {"updated_at": now_iso(), "id": a["id"]}
    if b.name is not None:
        row["name"] = b.name.strip()
    if b.geometry is not None:
        row.update(_aoi_values(b.geometry)); row["confirmed"] = 0              # a changed shape must be confirmed again
    if b.confirmed is not None:
        row["confirmed"] = 1 if b.confirmed else 0
    sets = ", ".join(f"{k}=:{k}" for k in row if k != "id")
    db.execute(f"UPDATE aois SET {sets} WHERE id=:id", row)
    if b.confirmed:
        audit.record("aoi.confirmed", "data", actor=ctx.user, entity_type="aoi", entity_id=a["id"], ip=ctx.ip, detail={"workspace_id": a["workspace_id"]})
    return G.aoi_payload(db.one("SELECT * FROM aois WHERE id=:id", {"id": a["id"]}))


@route("DELETE", "/aois/{aid}", tags=["aois"], summary="Delete an area of interest")
def delete_aoi(ctx: Ctx):
    a = _aoi(ctx, ctx.path["aid"], edit=True)
    db.execute("DELETE FROM aois WHERE id=:id", {"id": a["id"]})
    audit.record("aoi.deleted", "data", actor=ctx.user, entity_type="aoi", entity_id=a["id"], ip=ctx.ip, detail={"workspace_id": a["workspace_id"]})
    return {"ok": True}


# ================================================================================================== processing
class IndexIn(BaseModel):
    dataset_id: str = Field(pattern=ID)
    band_a: int = Field(ge=1, le=1000)
    band_b: int = Field(ge=1, le=1000)
    label: Optional[str] = Field(default=None, max_length=60)


class JobIn(BaseModel):
    aoi_id: str = Field(pattern=ID)
    dataset_ids: list[str] = Field(min_length=1, max_length=20)
    align_to: Optional[str] = Field(default=None, pattern=ID)
    resolution: Literal["reference", "finest", "coarsest"] = "reference"
    resampling: Literal["nearest", "bilinear"] = "nearest"
    index: Optional[IndexIn] = None
    project_id: Optional[str] = Field(default=None, pattern=ID)


@route("POST", "/workspaces/{wid}/jobs", body=JobIn, status=201, tags=["processing"], summary="Process the selected datasets inside a confirmed AOI")
def create_job(ctx: Ctx):
    w, _ = _writable(ctx, ctx.path["wid"])
    b = ctx.body
    a = db.one("SELECT * FROM aois WHERE id=:id AND workspace_id=:w", {"id": b.aoi_id, "w": w["id"]})
    if not a:
        raise ApiError(422, "validation_error", "Choose an area of interest from this workspace.")
    if not a["confirmed"]:
        raise ApiError(422, "aoi_not_confirmed", "Confirm the area of interest before processing.")
    ids = list(dict.fromkeys(b.dataset_ids))
    rows = db.all(f"SELECT id, category, status FROM geo_datasets WHERE workspace_id=:w AND id IN ({','.join(':d' + str(i) for i in range(len(ids)))})",
                  {"w": w["id"], **{f"d{i}": x for i, x in enumerate(ids)}})
    if len(rows) != len(ids):
        raise ApiError(422, "validation_error", "Some selected datasets are not in this workspace.")
    if not any(r["category"] == "raster" for r in rows):
        raise ApiError(422, "validation_error", "Select at least one raster dataset to process.")
    if db.scalar("SELECT COUNT(*) AS n FROM processing_jobs WHERE workspace_id=:w AND status IN ('queued','running')", {"w": w["id"]}):
        raise ApiError(409, "job_running", "A processing job is already running in this workspace. Wait for it to finish or cancel it.")
    if b.index and b.index.dataset_id not in ids:
        raise ApiError(422, "validation_error", "The index must use one of the selected datasets.")
    jid, t = new_id("job"), now_iso()
    cfg = {**b.model_dump(), "dataset_ids": ids}
    snap = {"id": a["id"], "name": a["name"], "geometry": loads(a["geometry"], None), "area_m2": a["area_m2"], "bbox": loads(a["bbox"], None)}
    db.insert("processing_jobs", {"id": jid, "workspace_id": w["id"], "project_id": _project_of(ctx, w["id"], b.project_id) or a.get("project_id"),
                                  "kind": "aoi_processing", "label": "AOI processing", "aoi_id": a["id"], "aoi_snapshot": dumps(snap), "config": dumps(cfg), "status": "queued",
                                  "stage": None, "progress": 0, "stages": dumps([{"key": k, "label": l, "status": "pending"} for k, l in G.STAGES]), "logs": "[]",
                                  "outputs": "[]", "summary": "{}", "warnings": "[]", "error": None, "cancel_requested": 0, "created_by": ctx.user.id,
                                  "created_at": t, "started_at": None, "finished_at": None})
    audit.record("processing.started", "data", actor=ctx.user, entity_type="job", entity_id=jid, ip=ctx.ip, detail={"workspace_id": w["id"], "aoi_id": a["id"], "datasets": ids})
    G.submit(jid)
    return G.job_payload(db.one("SELECT * FROM processing_jobs WHERE id=:id", {"id": jid}))


@route("GET", "/workspaces/{wid}/jobs", tags=["processing"], summary="Processing jobs in a workspace (newest first)")
def list_jobs(ctx: Ctx):
    _membership(ctx, ctx.path["wid"])
    pid = _project_of(ctx, ctx.path["wid"], None)
    kind = ctx.request.query_params.get("kind")
    rows = db.all("SELECT * FROM processing_jobs WHERE workspace_id=:w" + (" AND project_id=:p" if pid else "") + (" AND kind=:k" if kind else "") +
                  " ORDER BY created_at DESC LIMIT 60", {"w": ctx.path["wid"], "p": pid, "k": kind})
    out = []
    for r in rows:
        p = G.job_payload(r); p.pop("logs", None); out.append(p)
    return {"items": out}


def _job(ctx: Ctx, jid: str):
    j = db.one("SELECT * FROM processing_jobs WHERE id=:id", {"id": jid})
    if not j:
        raise ApiError(404, "not_found", "Processing job not found.")
    _membership(ctx, j["workspace_id"])
    return j


@route("GET", "/jobs/{jid}", tags=["processing"], summary="Job status, stages, logs and outputs")
def get_job(ctx: Ctx):
    return G.job_payload(_job(ctx, ctx.path["jid"]))


@route("POST", "/jobs/{jid}/cancel", tags=["processing"], summary="Ask a running job to stop")
def cancel_job(ctx: Ctx):
    j = _job(ctx, ctx.path["jid"])
    _writable(ctx, j["workspace_id"])
    if j["status"] not in ("queued", "running"):
        raise ApiError(409, "not_running", "This job is not running.")
    db.execute("UPDATE processing_jobs SET cancel_requested=1 WHERE id=:id", {"id": j["id"]})
    if j["status"] == "queued":
        db.execute("UPDATE processing_jobs SET status='cancelled', finished_at=:t WHERE id=:id", {"t": now_iso(), "id": j["id"]})
    return G.job_payload(db.one("SELECT * FROM processing_jobs WHERE id=:id", {"id": j["id"]}))


@route("GET", "/jobs/{jid}/files/{name}", tags=["processing"], summary="Download an output file")
def job_file(ctx: Ctx):
    j = _job(ctx, ctx.path["jid"])
    name = ctx.path["name"]
    known = {o["file"] for o in loads(j["outputs"], [])} | {o.get("preview", {}).get("file") for o in loads(j["outputs"], []) if o.get("preview")}
    if name not in known or "/" in name or "\\" in name:
        raise ApiError(404, "not_found", "File not found.")
    media = ("image/png" if name.endswith(".png") else "application/geo+json" if name.endswith(".geojson") else "application/json" if name.endswith(".json")
             else "text/csv" if name.endswith(".csv") else "image/tiff")
    return _file(G.job_dir(j["workspace_id"], j["id"]) / name, media, None if name.endswith((".png", ".geojson")) else name)


# ================================================================================================== presets
class PresetIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    config: dict


@route("GET", "/workspaces/{wid}/presets", tags=["processing"], summary="Saved processing configurations")
def list_presets(ctx: Ctx):
    _membership(ctx, ctx.path["wid"])
    return {"items": [{"id": p["id"], "name": p["name"], "config": loads(p["config"], {}), "created_at": p["created_at"]}
                      for p in db.all("SELECT * FROM processing_presets WHERE workspace_id=:w ORDER BY created_at DESC", {"w": ctx.path["wid"]})]}


@route("POST", "/workspaces/{wid}/presets", body=PresetIn, status=201, tags=["processing"], summary="Save a processing configuration")
def create_preset(ctx: Ctx):
    w, _ = _writable(ctx, ctx.path["wid"])
    allowed = {k: ctx.body.config.get(k) for k in ("dataset_ids", "align_to", "resolution", "resampling", "index", "aoi_id") if k in ctx.body.config}
    pid = new_id("pst")
    db.insert("processing_presets", {"id": pid, "workspace_id": w["id"], "name": ctx.body.name.strip(), "config": dumps(allowed), "created_by": ctx.user.id, "created_at": now_iso()})
    return {"id": pid, "name": ctx.body.name.strip(), "config": allowed}
