"""Uploaded geospatial datasets: storage, inspection, previews and AOI-based processing jobs.

Rules kept throughout:
  * The uploaded file is never modified. Every processed result is a new file in the job's output folder.
  * Processing runs only inside the confirmed area of interest (AOI), never on the whole file.
  * Progress, logs and results come from the work actually done — nothing is simulated.
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import shutil
import threading
import time
import traceback
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Optional

from ..config import settings
from ..db import db, dumps, loads
from ..util import new_id, now_iso

RASTER_EXT = {".tif", ".tiff", ".gtiff"}
VECTOR_EXT = {".geojson", ".json", ".gpkg", ".zip"}
TABLE_EXT = {".csv", ".xlsx"}
PHOTO_EXT = {".jpg", ".jpeg", ".png", ".heic", ".webp"}
ALLOWED_EXT = RASTER_EXT | VECTOR_EXT | TABLE_EXT | PHOTO_EXT | {".shp"}

CATEGORY_LABEL = {"raster": "Raster", "vector": "Vector", "table": "Table", "evidence": "Field evidence", "unknown": "Unknown"}


def ws_dir(wid: str) -> Path:
    return settings.storage_dir / "workspaces" / wid


def remove_workspace_files(wid: str) -> None:
    shutil.rmtree(ws_dir(wid), ignore_errors=True)


def _sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _jsonable(o):
    import numpy as np
    if isinstance(o, dict):
        return {str(k): _jsonable(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [_jsonable(v) for v in o]
    if isinstance(o, (np.floating,)):
        v = float(o); return None if math.isnan(v) or math.isinf(v) else v
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, float) and (math.isnan(o) or math.isinf(o)):
        return None
    return o


# ======================================================================================================== datasets
def store_upload(wid: str, user_id: str, upload: dict, project_id: str | None = None) -> dict:
    """Move an uploaded temp file into the workspace and inspect it. Returns the dataset row."""
    filename = upload["filename"]
    ext = os.path.splitext(filename)[1].lower()
    if ext not in ALLOWED_EXT:
        raise ValueError(f"“{ext or filename}” files are not supported. Upload GeoTIFF, GeoJSON, GeoPackage, zipped Shapefile, CSV, XLSX or photographs.")
    if ext == ".shp":
        raise ValueError("A shapefile is several files (.shp, .shx, .dbf, .prj). Put them in one .zip and upload the .zip.")
    did = new_id("dst")
    folder = ws_dir(wid) / "datasets" / did
    folder.mkdir(parents=True, exist_ok=True)
    dest = folder / ("source" + ext)
    shutil.move(upload["path"], dest)
    t = now_iso()
    category = "raster" if ext in RASTER_EXT else "vector" if ext in VECTOR_EXT else "table" if ext in TABLE_EXT else "evidence"
    row = {"id": did, "workspace_id": wid, "name": os.path.splitext(filename)[0][:120] or filename, "filename": filename, "ext": ext,
           "size_bytes": upload["size"], "sha256": None, "category": category, "kind_label": None, "status": "inspecting", "error": None,
           "meta": "{}", "storage_path": str(dest), "created_by": user_id, "created_at": t, "updated_at": t, "project_id": project_id}
    db.insert("geo_datasets", row)
    inspect_dataset(did)
    return db.one("SELECT * FROM geo_datasets WHERE id=:id", {"id": did})


def inspect_dataset(did: str) -> None:
    d = db.one("SELECT * FROM geo_datasets WHERE id=:id", {"id": did})
    path, ext = d["storage_path"], d["ext"]
    meta: dict = {}
    category, label, status, error = d["category"], None, "ready", None
    try:
        meta["sha256"] = _sha256(path)
        if ext in RASTER_EXT:
            from ..geo import raster as R
            meta.update(R.inspect(path))
            label = meta["raster_kind_label"]
            if meta.get("empty"):
                meta["map_ready"] = False
                raise ValueError("This GeoTIFF contains no pixel data: it declares a "
                                 f"{meta['width']:,} × {meta['height']:,} px grid but every data block is empty "
                                 "(often a failed or unclipped export). Re-export it clipped to your area.")
            if not meta.get("georeferenced"):
                meta["map_ready"] = False
                meta["note"] = "This TIFF has no georeferencing, so it cannot be placed on the map or processed. It is kept as-is."
            elif meta.get("crs_error"):
                meta["map_ready"] = False
                meta["note"] = meta["crs_error"]
            elif meta.get("rotated"):
                meta["map_ready"] = False
                meta["note"] = "Rotated (non north-up) rasters are not supported yet."
            else:
                meta["map_ready"] = True
                _render_dataset_preview(d, meta)
        elif ext in VECTOR_EXT:
            from ..geo import vector as V
            feats, crs, note = V.load(path, ".zip" if ext == ".zip" else ext)
            meta.update(V.summarise(feats, crs))
            if note:
                meta["note"] = "Read" + note
            fmt = {".zip": "Shapefile", ".gpkg": "GeoPackage"}.get(ext, "GeoJSON")
            types = ", ".join(f"{n} {t}" for t, n in meta["geometry_types"].items())
            label = f"{fmt} · {types or 'no geometry'}"
            with open(Path(path).parent / "features.geojson", "w", encoding="utf-8") as f:
                json.dump({"type": "FeatureCollection", "features": feats}, f, separators=(",", ":"))
            meta["map_ready"] = bool(meta["bounds"])
        elif ext in TABLE_EXT:
            from ..geo import tables as T
            meta.update(T.inspect_csv(path) if ext == ".csv" else T.inspect_xlsx(path))
            pts = meta.pop("points", None)
            if pts:
                with open(Path(path).parent / "features.geojson", "w", encoding="utf-8") as f:
                    json.dump(pts, f, separators=(",", ":"))
            label = f"{'CSV' if ext == '.csv' else 'Excel'} table · {meta['row_count']:,} rows × {meta['column_count']} columns"
            if meta.get("coordinate_columns"):
                label += f" · coordinates in {meta['coordinate_columns']['lat']}/{meta['coordinate_columns']['lon']}"
            meta["map_ready"] = bool(pts)
        else:
            from ..geo import tables as T
            meta.update(T.inspect_photo(path))
            label = f"Photograph {meta['width']}×{meta['height']}" + (" with GPS location" if meta.get("location") else " (no GPS location)")
            if meta.get("location"):
                with open(Path(path).parent / "features.geojson", "w", encoding="utf-8") as f:
                    json.dump({"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"name": d["name"], "taken_at": meta.get("taken_at")},
                               "geometry": {"type": "Point", "coordinates": [meta["location"]["lon"], meta["location"]["lat"]]}}]}, f)
            meta["map_ready"] = bool(meta.get("location"))
        _provenance_hints(d, path, ext, meta)
    except Exception as e:                                       # noqa: BLE001 — every failure is shown to the person
        status, error = "failed", (str(e) or e.__class__.__name__)[:500]
        if not isinstance(e, ValueError):
            traceback.print_exc()
    db.execute("UPDATE geo_datasets SET status=:s, error=:e, meta=:m, category=:c, kind_label=:k, sha256=:h, updated_at=:t WHERE id=:id",
               {"s": status, "e": error, "m": dumps(_jsonable(meta)), "c": category, "k": label, "h": meta.get("sha256"), "t": now_iso(), "id": did})


def _provenance_hints(d: dict, path: str, ext: str, meta: dict) -> None:
    """Flag data that declares itself synthetic or derived, and read point locations from table preambles."""
    import re
    text = ""
    if ext in VECTOR_EXT or ext in TABLE_EXT:
        if ext not in (".zip", ".gpkg", ".xlsx"):
            with open(path, "rb") as f:
                text = f.read(262144).decode("utf-8", errors="replace")
    name = (d.get("filename") or "").upper()
    if "SYNTHETIC" in text or "SYNTHETIC" in name:
        meta["synthetic"] = True
        meta["provenance_note"] = "The file declares itself SYNTHETIC test data. It is kept and labelled as such everywhere it is used."
    elif re.search(r"\bDERIVED\b", text) or "DERIVED" in name:
        meta["derived_hint"] = True
        meta["provenance_note"] = "The file declares itself derived from other data (e.g. image segmentation), not an official record."
    pre = " ".join(meta.get("preamble") or [])
    m = re.search(r"latitude\s+(-?[0-9.]+)\s+longitude\s+(-?[0-9.]+)", pre, re.I)
    if m and not meta.get("bounds"):
        lat, lon = float(m.group(1)), float(m.group(2))
        meta["location"] = {"lat": lat, "lon": lon}
        meta["bounds"] = [lon, lat, lon, lat]
        with open(Path(path).parent / "features.geojson", "w", encoding="utf-8") as f:
            json.dump({"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"name": d["name"], "source": (meta.get("preamble") or [""])[0]},
                       "geometry": {"type": "Point", "coordinates": [lon, lat]}}]}, f)
        meta["map_ready"] = True


def _render_dataset_preview(d: dict, meta: dict) -> None:
    from ..geo import preview as P
    out = str(Path(d["storage_path"]).parent / "preview.png")
    info = P.render(d["storage_path"], out)
    meta["preview"] = {"corners": info["corners"], "width": info["width"], "height": info["height"], "mode": info["mode"],
                       "bands": info.get("bands"), "stretch": info.get("stretch"), "legend": info.get("legend")}


def dataset_payload(d: dict) -> dict:
    meta = loads(d["meta"], {})
    out = {k: d[k] for k in ("id", "workspace_id", "name", "filename", "ext", "size_bytes", "category", "kind_label", "status", "error", "created_at", "updated_at")}
    out["project_id"] = d.get("project_id"); out["role"] = d.get("role"); out["origin"] = d.get("origin") or "upload"
    out["derived_from"] = loads(d.get("derived_from") or "[]", []); out["job_id"] = d.get("job_id")
    out["synthetic"] = bool(meta.get("synthetic")); out["sha256"] = d.get("sha256")
    out["category_label"] = CATEGORY_LABEL.get(d["category"], d["category"])
    out["meta"] = {k: v for k, v in meta.items() if k not in ("footprint",)}
    out["footprint"] = meta.get("footprint")
    out["has_preview"] = bool(meta.get("preview"))
    out["has_features"] = (Path(d["storage_path"]).parent / "features.geojson").exists()
    return out


# ======================================================================================================== AOIs
def aoi_payload(a: dict) -> dict:
    return {"id": a["id"], "workspace_id": a["workspace_id"], "project_id": a.get("project_id"), "name": a["name"], "geometry": loads(a["geometry"], None), "source": a["source"],
            "source_dataset_id": a["source_dataset_id"], "area_m2": a["area_m2"], "area_ha": a["area_m2"] / 10000.0, "perimeter_m": a["perimeter_m"],
            "bbox": loads(a["bbox"], None), "confirmed": bool(a["confirmed"]), "created_at": a["created_at"], "updated_at": a["updated_at"]}


def geom_bbox(g: dict) -> list:
    from ..geo.vector import bbox
    return bbox([{"geometry": g}])


# ======================================================================================================== jobs
STAGES = [
    ("validation", "Dataset validation"),
    ("clip", "AOI clipping"),
    ("align", "Spatial alignment"),
    ("quality", "Data quality checks"),
    ("raster", "Raster processing"),
    ("features", "Feature extraction"),
    ("prepare", "Analysis preparation"),
]
_WEIGHTS = {"validation": 5, "clip": 30, "align": 20, "quality": 10, "raster": 15, "features": 15, "prepare": 5}

PIPELINES: dict = {}          # kind -> (stages, weights, runner); filled below and by services.pipelines


def register_pipeline(kind: str, stages: list, weights: dict, runner) -> None:
    PIPELINES[kind] = (stages, weights, runner)


_pool = ThreadPoolExecutor(max_workers=int(os.getenv("FV_PROCESSING_WORKERS", "1")), thread_name_prefix="fv-proc")
_lock = threading.Lock()


class Cancelled(Exception):
    pass


def job_dir(wid: str, jid: str) -> Path:
    return ws_dir(wid) / "jobs" / jid


def submit(jid: str) -> None:
    _pool.submit(_run_safe, jid)


def recover_interrupted() -> None:
    """Jobs that were running when the server stopped cannot continue: say so plainly."""
    for j in db.all("SELECT id, logs FROM processing_jobs WHERE status IN ('queued','running')"):
        logs = loads(j["logs"], [])
        logs.append({"t": now_iso(), "level": "error", "msg": "The server restarted while this job was running. Start the processing again."})
        db.execute("UPDATE processing_jobs SET status='failed', error=:e, logs=:l, finished_at=:t WHERE id=:id",
                   {"e": "Interrupted by a server restart.", "l": dumps(logs), "t": now_iso(), "id": j["id"]})


class _Job:
    def __init__(self, jid: str):
        self.row = db.one("SELECT * FROM processing_jobs WHERE id=:id", {"id": jid})
        self.id = jid
        self.wid = self.row["workspace_id"]
        self.config = loads(self.row["config"], {})
        self.aoi = loads(self.row["aoi_snapshot"], {})
        self.kind = self.row.get("kind") or "aoi_processing"
        self.project_id = self.row.get("project_id")
        stages, self.weights, self.runner = PIPELINES[self.kind]
        self.stages = [{"key": k, "label": l, "status": "pending", "detail": None, "started_at": None, "finished_at": None} for k, l in stages]
        self.logs: list = []
        self.warnings: list = []
        self.outputs: list = []
        self.summary: dict = {}
        self.progress = 0.0
        self.dir = job_dir(self.wid, jid)
        self._last_flush = 0.0

    # ------------------------------------------------------------------ state
    def log(self, msg: str, level: str = "info"):
        self.logs.append({"t": now_iso(), "level": level, "msg": msg})
        self.flush()

    def warn(self, msg: str):
        self.warnings.append(msg)
        self.log(msg, "warning")

    def flush(self, force: bool = False, **extra):
        now = time.time()
        if not force and now - self._last_flush < 0.4:
            return
        self._last_flush = now
        row = {"progress": round(self.progress, 2), "stages": dumps(self.stages), "logs": dumps(self.logs[-500:]), "outputs": dumps(_jsonable(self.outputs)),
               "summary": dumps(_jsonable(self.summary)), "warnings": dumps(self.warnings), "id": self.id}
        row.update(extra)
        sets = ", ".join(f"{k}=:{k}" for k in row if k != "id")
        db.execute(f"UPDATE processing_jobs SET {sets} WHERE id=:id", row)
        if db.scalar("SELECT cancel_requested AS c FROM processing_jobs WHERE id=:id", {"id": self.id}):
            raise Cancelled()

    def stage(self, key: str):
        for s in self.stages:
            if s["key"] == key:
                s["status"] = "running"; s["started_at"] = now_iso()
        self.current = key
        self.flush(force=True, stage=key)

    def stage_progress(self, frac: float):
        W = self.weights
        done = sum(W[s["key"]] for s in self.stages if s["status"] in ("done", "skipped"))
        self.progress = min(99.0, (done + W[self.current] * max(0.0, min(1.0, frac))) * 100 / sum(W.values()))
        self.flush()

    def stage_done(self, detail: str, skipped: bool = False):
        for s in self.stages:
            if s["key"] == self.current:
                s["status"] = "skipped" if skipped else "done"; s["finished_at"] = now_iso(); s["detail"] = detail
        self.stage_progress(0.0)
        self.flush(force=True)


def _run_safe(jid: str) -> None:
    job = None
    try:
        job = _Job(jid)
        db.execute("UPDATE processing_jobs SET status='running', started_at=:t WHERE id=:id", {"t": now_iso(), "id": jid})
        job.runner(job)
        job.progress = 100.0
        job.flush(force=True, status="succeeded", finished_at=now_iso(), stage=None)
    except Cancelled:
        if job:
            for s in job.stages:
                if s["status"] == "running":
                    s["status"] = "cancelled"
            job.logs.append({"t": now_iso(), "level": "warning", "msg": "Cancelled at your request. Partial outputs were removed."})
            shutil.rmtree(job.dir, ignore_errors=True)
            job.outputs = []
            db.execute("UPDATE processing_jobs SET status='cancelled', finished_at=:t, stages=:s, logs=:l, outputs='[]' WHERE id=:id",
                       {"t": now_iso(), "s": dumps(job.stages), "l": dumps(job.logs), "id": jid})
    except Exception as e:                                       # noqa: BLE001
        traceback.print_exc()
        msg = str(e) or e.__class__.__name__
        if job:
            for s in job.stages:
                if s["status"] == "running":
                    s["status"] = "failed"; s["detail"] = msg[:300]
            job.logs.append({"t": now_iso(), "level": "error", "msg": msg[:1000]})
            try:
                job._last_flush = 0
                job.flush(force=True, status="failed", error=msg[:1000], finished_at=now_iso())
            except Cancelled:
                pass
        else:
            db.execute("UPDATE processing_jobs SET status='failed', error=:e, finished_at=:t WHERE id=:id", {"e": msg[:1000], "t": now_iso(), "id": jid})


def _fmt_area(m2: float) -> str:
    return f"{m2 / 1e4:,.2f} ha" if m2 < 1e8 else f"{m2 / 1e6:,.1f} km²"


def _run(job: _Job) -> None:
    import numpy as np
    from ..geo import preview as P
    from ..geo import raster as R
    from ..geo.crs import from_epsg, transform as xform
    from ..geo.vector import area_m2

    cfg = job.config
    aoi_geom = job.aoi["geometry"]
    job.dir.mkdir(parents=True, exist_ok=True)
    t_start = time.time()
    job.summary = {"aoi": {"name": job.aoi.get("name"), "area_m2": job.aoi.get("area_m2"), "bbox": job.aoi.get("bbox")}, "inputs": [], "started": now_iso()}
    job.log(f"Processing area “{job.aoi.get('name')}” ({_fmt_area(job.aoi.get('area_m2') or 0)}).")

    # ---------------------------------------------------------------- 1. validation
    job.stage("validation")
    datasets = [db.one("SELECT * FROM geo_datasets WHERE id=:id AND workspace_id=:w", {"id": i, "w": job.wid}) for i in cfg["dataset_ids"]]
    rasters = []
    for k, d in enumerate(datasets):
        if not d:
            raise ValueError("A selected dataset no longer exists.")
        meta = loads(d["meta"], {})
        if d["status"] != "ready":
            raise ValueError(f"“{d['name']}” is not ready ({d['status']}).")
        if d["category"] != "raster":
            job.log(f"“{d['name']}” is a {CATEGORY_LABEL[d['category']].lower()} dataset; it is kept as a reference layer and not processed here.")
            continue
        if not meta.get("map_ready"):
            raise ValueError(f"“{d['name']}” cannot be processed: {meta.get('note') or 'it is not georeferenced.'}")
        if not os.path.exists(d["storage_path"]):
            raise ValueError(f"The file for “{d['name']}” is missing on the server.")
        rb = meta["bounds"]; ab = job.aoi["bbox"]
        if rb[2] < ab[0] or rb[0] > ab[2] or rb[3] < ab[1] or rb[1] > ab[3]:
            raise ValueError(f"“{d['name']}” does not overlap the area of interest.")
        rasters.append((d, meta))
        job.log(f"Validated “{d['name']}”: {meta['width']}×{meta['height']} px, {meta['bands']} band(s), {meta['dtype']}, {meta['crs']['name']}.")
        job.stage_progress((k + 1) / len(datasets))
    if not rasters:
        raise ValueError("Select at least one georeferenced raster to process.")
    job.stage_done(f"{len(rasters)} raster(s) valid")

    # ---------------------------------------------------------------- 2. clip to AOI
    job.stage("clip")
    clipped = []
    max_bytes = int(os.getenv("FV_MAX_CLIP_MB", "1536")) * 1024 * 1024
    for k, (d, meta) in enumerate(rasters):
        with R.Raster(d["storage_path"]) as r:
            info = r.info
            polys = R.polygons_of(aoi_geom)
            rings_px = []
            for poly in polys:
                for ring in poly:
                    dense = np.array(R.densify(ring, 0.0005))
                    x, y = info.crs.from_lonlat(dense[:, 0], dense[:, 1])
                    c, rr = info.transform.colrow(x, y)
                    rings_px.append(np.stack([c, rr], axis=1))
            allp = np.concatenate(rings_px)
            c0 = max(0, int(math.floor(allp[:, 0].min()))); c1 = min(info.width, int(math.ceil(allp[:, 0].max())))
            r0 = max(0, int(math.floor(allp[:, 1].min()))); r1 = min(info.height, int(math.ceil(allp[:, 1].max())))
            if c1 <= c0 or r1 <= r0:
                raise ValueError(f"The area of interest does not cover any pixel of “{d['name']}”.")
            nbytes = (r1 - r0) * (c1 - c0) * info.bands * np.dtype(info.dtype).itemsize
            if nbytes > max_bytes:
                raise ValueError(f"The AOI window of “{d['name']}” is {nbytes / 2**20:,.0f} MB, more than this server processes at once "
                                 f"({max_bytes / 2**20:,.0f} MB). Draw a smaller area of interest.")
            job.log(f"Reading window rows {r0}–{r1}, columns {c0}–{c1} of “{d['name']}” ({(r1 - r0) * (c1 - c0):,} pixels).")
            arr = r.read(r0, r1, c0, c1)
            shifted = [np.stack([p[:, 0] - c0, p[:, 1] - r0], axis=1) for p in rings_px]
            inside = R.rasterize(shifted, r1 - r0, c1 - c0)
            n_in = int(inside.sum())
            if n_in == 0:
                raise ValueError(f"The area of interest is smaller than one pixel of “{d['name']}”.")
            nodata = info.nodata
            if nodata is None:
                nodata = float("nan") if np.issubdtype(arr.dtype, np.floating) else (0 if np.issubdtype(arr.dtype, np.unsignedinteger) else int(np.iinfo(arr.dtype).min) if np.issubdtype(arr.dtype, np.integer) else 0)
                job.log(f"“{d['name']}” has no NoData value; {nodata} is used for pixels outside the AOI.")
            arr[:, ~inside] = nodata
            t2 = info.transform.shifted(c0, r0)
            name = f"{_slug(d['name'])}_aoi.tif"
            out = str(job.dir / name)
            R.write_geotiff(out, arr, t2, info.crs, nodata=nodata, band_names=info.band_names or None)
            valid = R.valid_mask(arr, nodata)
            clipped.append({"dataset": d, "meta": meta, "path": out, "arr": arr, "t": t2, "crs": info.crs, "nodata": nodata, "valid": valid,
                            "inside": inside, "band_names": info.band_names, "name": name})
            job.outputs.append(_output(out, "clipped", f"{d['name']} clipped to AOI", d["id"], info.crs, arr.shape, t2))
            job.log(f"Clipped “{d['name']}” → {name}: {arr.shape[2]}×{arr.shape[1]} px, {n_in:,} pixels inside the AOI.")
        job.stage_progress((k + 1) / len(rasters))
    job.stage_done(f"{len(clipped)} clipped output(s); sources unchanged")

    # ---------------------------------------------------------------- 3. alignment
    job.stage("align")
    if len(clipped) == 1:
        job.log("Only one raster: no alignment needed.")
        job.stage_done("Not needed for a single raster", skipped=True)
        ref = clipped[0]
    else:
        choice = cfg.get("align_to") or clipped[0]["dataset"]["id"]
        ref = next((c for c in clipped if c["dataset"]["id"] == choice), clipped[0])
        res_mode = cfg.get("resolution", "reference")
        method = cfg.get("resampling", "nearest")
        def res_m(c):
            return math.hypot(c["t"].a, c["t"].d) * (111320 if c["crs"].kind == "geographic" else 1)
        target = ref
        tres = math.hypot(ref["t"].a, ref["t"].d)
        if res_mode in ("finest", "coarsest"):
            pick = min(clipped, key=res_m) if res_mode == "finest" else max(clipped, key=res_m)
            scale = res_m(pick) / res_m(ref)
            tres = tres * scale
        # Grid in the reference CRS covering the AOI.
        dense = np.array([p for poly in R.polygons_of(aoi_geom) for p in R.densify(poly[0], 0.0005)])
        ax, ay = ref["crs"].from_lonlat(dense[:, 0], dense[:, 1])
        gx0, gx1, gy0, gy1 = float(ax.min()), float(ax.max()), float(ay.min()), float(ay.max())
        # Snap to the reference grid so the reference raster is unchanged.
        ox, oy = ref["t"].c, ref["t"].f
        gx0 = ox + math.floor((gx0 - ox) / tres) * tres; gy1 = oy - math.floor((oy - gy1) / tres) * tres
        W = max(1, int(math.ceil((gx1 - gx0) / tres))); H = max(1, int(math.ceil((gy1 - gy0) / tres)))
        if W * H > 400_000_000:
            raise ValueError("The aligned grid would be too large. Choose a coarser resolution or a smaller AOI.")
        gt = R.Affine(tres, 0.0, gx0, 0.0, -tres, gy1)
        job.log(f"Aligning {len(clipped)} rasters to the grid of “{ref['dataset']['name']}” ({ref['crs'].name}, {tres:g} {ref['crs'].units} pixels, {method} resampling).")
        aligned = []
        rings_px = []
        for poly in R.polygons_of(aoi_geom):
            for ring in poly:
                dd = np.array(R.densify(ring, 0.0005)); x, y = ref["crs"].from_lonlat(dd[:, 0], dd[:, 1]); c, rr = gt.colrow(x, y)
                rings_px.append(np.stack([c, rr], axis=1))
        grid_inside = R.rasterize(rings_px, H, W)
        for k, c in enumerate(clipped):
            out_arr = R.resample_to_grid(c["arr"], c["t"], c["crs"], gt, ref["crs"], H, W, c["nodata"], method=method)
            out_arr[:, ~grid_inside] = c["nodata"]
            name = f"{_slug(c['dataset']['name'])}_aligned.tif"
            out = str(job.dir / name)
            R.write_geotiff(out, out_arr, gt, ref["crs"], nodata=c["nodata"], band_names=c["band_names"] or None)
            aligned.append({**c, "arr": out_arr, "t": gt, "crs": ref["crs"], "valid": R.valid_mask(out_arr, c["nodata"]), "inside": grid_inside, "path": out, "name": name})
            job.outputs.append(_output(out, "aligned", f"{c['dataset']['name']} on the common grid", c["dataset"]["id"], ref["crs"], out_arr.shape, gt))
            job.log(f"Aligned “{c['dataset']['name']}” → {name} ({W}×{H} px).")
            job.stage_progress((k + 1) / len(clipped))
        clipped = aligned
        ref = clipped[0]
        job.stage_done(f"{len(clipped)} rasters on one {W}×{H} grid ({ref['crs'].name})")

    # ---------------------------------------------------------------- 4. quality checks
    job.stage("quality")
    quality = []
    for k, c in enumerate(clipped):
        inside = c["inside"]; valid = c["valid"] & inside
        n_in = int(inside.sum()); n_valid = int(valid.sum())
        pct = 100.0 * n_valid / n_in if n_in else 0.0
        q = {"dataset_id": c["dataset"]["id"], "name": c["dataset"]["name"], "pixels_in_aoi": n_in, "valid_pixels": n_valid, "valid_percent": round(pct, 2),
             "nodata_percent": round(100 - pct, 2)}
        consts = []
        for b in range(c["arr"].shape[0]):
            v = c["arr"][b][valid]
            if v.size and float(v.min()) == float(v.max()):
                consts.append(b + 1)
        q["constant_bands"] = consts
        quality.append(q)
        job.log(f"Quality of “{c['dataset']['name']}”: {pct:.1f} % of AOI pixels have data.")
        if pct < 50:
            job.warn(f"Only {pct:.1f} % of the AOI has data in “{c['dataset']['name']}”; part of the AOI lies outside the raster or in NoData.")
        if consts:
            job.warn(f"Band(s) {', '.join(map(str, consts))} of “{c['dataset']['name']}” have the same value everywhere in the AOI.")
        job.stage_progress((k + 1) / len(clipped))
    # AOI coverage by the raster footprint, from the AOI area.
    job.summary["quality"] = quality
    job.stage_done("; ".join(f"{q['valid_percent']:.1f} % valid" for q in quality))

    # ---------------------------------------------------------------- 5. raster processing
    job.stage("raster")
    idx_cfg = cfg.get("index")
    index_out = None
    if idx_cfg:
        c = next((x for x in clipped if x["dataset"]["id"] == idx_cfg["dataset_id"]), None)
        if c is None:
            raise ValueError("The dataset chosen for the index is not part of this processing.")
        a_b, b_b = int(idx_cfg["band_a"]) - 1, int(idx_cfg["band_b"]) - 1
        nb = c["arr"].shape[0]
        if not (0 <= a_b < nb and 0 <= b_b < nb) or a_b == b_b:
            raise ValueError(f"Choose two different bands between 1 and {nb} for the index.")
        A = c["arr"][a_b].astype("float32"); B = c["arr"][b_b].astype("float32")
        ok = c["valid"] & c["inside"] & ((A + B) != 0)
        idx = np.full(A.shape, np.nan, dtype="float32")
        idx[ok] = (A[ok] - B[ok]) / (A[ok] + B[ok])
        label = idx_cfg.get("label") or f"Normalised difference (band {a_b + 1} − band {b_b + 1})"
        name = f"{_slug(idx_cfg.get('label') or 'index')}.tif"
        out = str(job.dir / name)
        R.write_geotiff(out, idx[None], c["t"], c["crs"], nodata=float("nan"), band_names=[label])
        index_out = {"path": out, "arr": idx[None], "label": label, "valid": ok, "t": c["t"], "crs": c["crs"], "name": name}
        job.outputs.append(_output(out, "index", label, c["dataset"]["id"], c["crs"], (1,) + idx.shape, c["t"]))
        job.log(f"Computed {label} from “{c['dataset']['name']}” bands {a_b + 1} and {b_b + 1} → {name}.")
    else:
        job.log("No index requested.")
    job.stage_progress(0.4)
    for k, o in enumerate(job.outputs):
        png = o["path"][:-4] + ".png"
        info = P.render(o["path"], png, kind="index" if o["role"] == "index" else "")
        o["preview"] = {"file": os.path.basename(png), "corners": info["corners"], "mode": info["mode"], "bands": info.get("bands"), "legend": info.get("legend")}
        job.stage_progress(0.4 + 0.6 * (k + 1) / len(job.outputs))
    job.log(f"Rendered {len(job.outputs)} map preview(s).")
    job.stage_done(("Index computed; " if index_out else "") + f"{len(job.outputs)} preview(s) rendered")

    # ---------------------------------------------------------------- 6. feature extraction
    job.stage("features")
    features = []
    for k, c in enumerate(clipped):
        valid = c["valid"] & c["inside"]
        stats = R.band_stats(c["arr"], valid)
        for s in stats:
            nm = (c["band_names"] or [])
            s["name"] = nm[s["band"] - 1] if s["band"] - 1 < len(nm) and nm[s["band"] - 1] else f"Band {s['band']}"
        px_area = abs(c["t"].a * c["t"].e - c["t"].b * c["t"].d)
        features.append({"dataset_id": c["dataset"]["id"], "name": c["dataset"]["name"], "band_stats": stats, "pixel_area": px_area, "pixel_area_units": f"{c['crs'].units}²"})
        job.log(f"Extracted per-band statistics for “{c['dataset']['name']}” ({len(stats)} band(s)).")
        job.stage_progress((k + 1) / (len(clipped) + (1 if index_out else 0)))
    if index_out:
        st = R.band_stats(index_out["arr"], index_out["valid"], bins=40)[0]
        st["name"] = index_out["label"]
        v = index_out["arr"][0][index_out["valid"]]
        classes = [("< 0", -1.0, 0.0), ("0 – 0.2", 0.0, 0.2), ("0.2 – 0.4", 0.2, 0.4), ("0.4 – 0.6", 0.4, 0.6), ("≥ 0.6", 0.6, 1.01)]
        st["classes"] = [{"label": l, "percent": round(100.0 * float(((v >= lo) & (v < hi)).sum()) / max(1, v.size), 2)} for l, lo, hi in classes]
        features.append({"index": True, "name": index_out["label"], "band_stats": [st]})
        job.log(f"{index_out['label']}: mean {st.get('mean', float('nan')):.3f}, median {st.get('median', float('nan')):.3f}.")
    job.summary["features"] = features
    job.stage_done(f"Statistics for {sum(len(f['band_stats']) for f in features)} band(s)")

    # ---------------------------------------------------------------- 7. analysis preparation
    job.stage("prepare")
    for o in job.outputs:
        o["size_bytes"] = os.path.getsize(o["path"])
        o["sha256"] = _sha256(o["path"])
    aoi_file = job.dir / "aoi.geojson"
    with open(aoi_file, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"name": job.aoi.get("name"), "area_m2": job.aoi.get("area_m2")}, "geometry": aoi_geom}]}, f)
    manifest = {"job_id": job.id, "workspace_id": job.wid, "created": now_iso(), "aoi": {"name": job.aoi.get("name"), "area_m2": job.aoi.get("area_m2"), "crs": "EPSG:4326", "file": "aoi.geojson"},
                "config": cfg, "inputs": [{"dataset_id": c["dataset"]["id"], "name": c["dataset"]["name"], "filename": c["dataset"]["filename"], "sha256": c["dataset"]["sha256"],
                                            "crs": c["meta"]["crs"], "size": [c["meta"]["width"], c["meta"]["height"]], "bands": c["meta"]["bands"]} for c in clipped],
                "outputs": [{k: o[k] for k in ("file", "role", "label", "crs", "size", "bands", "sha256", "size_bytes")} for o in job.outputs],
                "quality": quality, "warnings": job.warnings}
    with open(job.dir / "manifest.json", "w", encoding="utf-8") as f:
        json.dump(_jsonable(manifest), f, indent=2)
    job.outputs.append({"file": "aoi.geojson", "path": str(aoi_file), "role": "aoi", "label": "Area of interest used (GeoJSON)", "size_bytes": os.path.getsize(aoi_file)})
    job.outputs.append({"file": "manifest.json", "path": str(job.dir / "manifest.json"), "role": "manifest", "label": "Processing manifest (inputs, outputs, checksums)",
                        "size_bytes": os.path.getsize(job.dir / "manifest.json")})
    job.summary["inputs"] = manifest["inputs"]
    job.summary["duration_s"] = round(time.time() - t_start, 2)
    job.summary["finished"] = now_iso()
    job.log(f"Finished in {job.summary['duration_s']:.1f} s. {len(job.outputs)} output file(s) written; source files unchanged.")
    job.stage_done("Manifest and AOI written")


def _output(path, role, label, dataset_id, crs, shape, t):
    import numpy as np
    return {"file": os.path.basename(path), "path": path, "role": role, "label": label, "dataset_id": dataset_id, "crs": crs.to_dict(),
            "size": [int(shape[2]), int(shape[1])], "bands": int(shape[0]), "resolution": [abs(t.a), abs(t.e)]}


def _slug(s: str) -> str:
    import re
    return (re.sub(r"[^A-Za-z0-9]+", "_", s).strip("_") or "dataset")[:60]


def job_payload(j: dict) -> dict:
    outs = loads(j["outputs"], [])
    for o in outs:
        o.pop("path", None)
    return {"id": j["id"], "workspace_id": j["workspace_id"], "project_id": j.get("project_id"), "kind": j.get("kind") or "aoi_processing",
            "label": j.get("label"), "aoi_id": j["aoi_id"] or None, "aoi": loads(j["aoi_snapshot"], {}), "config": loads(j["config"], {}),
            "status": j["status"], "stage": j["stage"], "progress": j["progress"], "stages": loads(j["stages"], []), "logs": loads(j["logs"], []),
            "outputs": outs, "summary": loads(j["summary"], {}), "warnings": loads(j["warnings"], []), "error": j["error"],
            "created_at": j["created_at"], "started_at": j["started_at"], "finished_at": j["finished_at"]}


register_pipeline("aoi_processing", STAGES, _WEIGHTS, _run)
