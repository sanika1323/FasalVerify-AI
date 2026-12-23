"""One-click "Run AI model": the project's real pipelines chained as one job, plus satellite layers for the results map.

The run reuses the existing jobs (parcel features → predictions → DCS verification) as child jobs, so every output,
log, lineage record and audit stays exactly as if an analyst had started them one by one. Its stages move only when
the child job really reaches that point. Nothing is simulated: a missing input or a failed child stops the run with
the real reason.

Satellite layers (true colour, false colour, NDVI, NDWI, NDRE, NDMI, BSI, Sentinel-1 VV/VH) are rendered from the same
rasters that the features run read, masked with SCL where present, and cached as PNG overlays beside that run.
"""
from __future__ import annotations

import json
import os
from datetime import date
from pathlib import Path

import numpy as np

from ..db import db, dumps, loads
from ..util import new_id, now_iso
from . import geodata as G
from . import pipelines as PL

STAGES = [
    ("prepare", "Preparing model inputs"),
    ("coverage", "Validating geospatial coverage"),
    ("features", "Extracting parcel-level features"),
    ("classify", "Running crop classification"),
    ("outputs", "Calculating prediction outputs"),
    ("verify", "Generating verification results"),
    ("visuals", "Preparing intelligence visualizations"),
]
WEIGHTS = {"prepare": 3, "coverage": 4, "features": 38, "classify": 25, "outputs": 10, "verify": 12, "visuals": 8}
S1_RE = ("vv", "vh")


# =================================================================================================== child jobs
def _child(parent, kind: str, cfg: dict, label: str, aoi: dict | None = None, on_stage=None) -> dict:
    """Run one existing pipeline as a child job, inline, and feed its real progress into the parent's current stage."""
    jid = new_id("job")
    snap = {}
    if aoi:
        snap = {"id": aoi["id"], "name": aoi["name"], "geometry": loads(aoi["geometry"], None), "area_m2": aoi["area_m2"], "bbox": loads(aoi["bbox"], None)}
    db.insert("processing_jobs", {"id": jid, "workspace_id": parent.wid, "project_id": parent.project_id, "kind": kind, "label": label,
                                  "aoi_id": aoi["id"] if aoi else "", "aoi_snapshot": dumps(snap), "config": dumps(cfg), "status": "running",
                                  "stage": None, "progress": 0, "stages": dumps([{"key": k, "label": l, "status": "pending"} for k, l in G.PIPELINES[kind][0]]),
                                  "logs": "[]", "outputs": "[]", "summary": dumps({"parent_job_id": parent.id}), "warnings": "[]", "error": None,
                                  "cancel_requested": 0, "created_by": parent.row["created_by"], "created_at": now_iso(), "started_at": now_iso(), "finished_at": None})
    child = G._Job(jid)
    child.summary = {"parent_job_id": parent.id}
    base_flush = child.flush

    def flush(force: bool = False, **extra):
        base_flush(force=force, **extra)
        if on_stage:
            on_stage(child)
        parent.stage_progress(child.progress / 100.0)       # also raises Cancelled if the person cancelled the run
    child.flush = flush
    parent.log(f"Started {label} ({jid}).")
    try:
        child.runner(child)
        child.progress = 100.0
        base_flush(force=True, status="succeeded", finished_at=now_iso(), stage=None)
    except G.Cancelled:
        db.execute("UPDATE processing_jobs SET status='cancelled', finished_at=:t WHERE id=:id", {"t": now_iso(), "id": jid})
        raise
    except Exception as e:                                                   # noqa: BLE001
        msg = str(e) or e.__class__.__name__
        for s in child.stages:
            if s["status"] == "running":
                s["status"] = "failed"; s["detail"] = msg[:300]
        child.logs.append({"t": now_iso(), "level": "error", "msg": msg[:1000]})
        child._last_flush = 0
        base_flush(force=True, status="failed", error=msg[:1000], finished_at=now_iso())
        raise ValueError(f"{label} failed: {msg}")
    for w in child.warnings:
        parent.warn(w)
    return db.one("SELECT * FROM processing_jobs WHERE id=:id", {"id": jid})


def _roles(pid: str) -> dict:
    out: dict = {}
    for d in db.all("SELECT * FROM geo_datasets WHERE project_id=:p AND status='ready' ORDER BY created_at DESC", {"p": pid}):
        if d.get("role"):
            out.setdefault(d["role"], []).append(d)
    return out


def _band_files(pid: str) -> list:
    """Unassigned single-band Sentinel-2 / Sentinel-1 files (B02…B12, SCL, VV, VH): the features run groups them itself."""
    out = []
    for d in db.all("SELECT * FROM geo_datasets WHERE project_id=:p AND status='ready' AND category='raster' AND (role IS NULL OR role='') AND origin!='derived'", {"p": pid}):
        nm = (d["name"] or "").strip().upper()
        if PL.S2_BAND_RE.match(nm) or nm.lower() in S1_RE:
            out.append(d)
    return out


def _aoi_for(job, parcels: dict) -> dict:
    a = db.one("SELECT * FROM aois WHERE project_id=:p AND confirmed=1 ORDER BY updated_at DESC", {"p": job.project_id})
    if a:
        return a
    # No confirmed study area yet: use the parcel boundary layer's outline, saved and confirmed like any area the person draws.
    from ..geo.vector import area_m2, perimeter_m, union_polygons, validate_polygon
    feats = json.load(open(PL._features_path(parcels), encoding="utf-8"))["features"]
    g = validate_polygon(union_polygons(feats))
    aid = new_id("aoi"); t = now_iso()
    db.insert("aois", {"id": aid, "workspace_id": job.wid, "project_id": job.project_id, "name": f"Study area from {parcels['name']}"[:80],
                       "source": "upload", "source_dataset_id": parcels["id"], "confirmed": 1, "created_by": job.row["created_by"],
                       "created_at": t, "updated_at": t, "geometry": dumps(g), "area_m2": area_m2(g), "perimeter_m": perimeter_m(g), "bbox": dumps(G.geom_bbox(g))})
    job.log(f"No confirmed study area: the outline of {parcels['name']} was saved as the study area.")
    return db.one("SELECT * FROM aois WHERE id=:id", {"id": aid})


def run_model(job) -> None:
    pid = job.project_id
    # ------------------------------------------------------------------ 1. inputs
    job.stage("prepare")
    roles = _roles(pid)
    parcels = (roles.get("parcels") or [None])[0]
    if not parcels:
        raise ValueError("Upload parcel boundaries (GeoJSON, GeoPackage or zipped Shapefile) before running the model.")
    rasters = {d["id"]: d for k in ("optical", "sar") for d in roles.get(k, [])}
    for d in _band_files(pid):
        rasters.setdefault(d["id"], d)
    if not rasters:
        raise ValueError("Upload Sentinel-2 imagery (a stacked scene or the band files B02…B12 with SCL) before running the model.")
    models = {}
    for m in db.all("SELECT * FROM project_models WHERE project_id=:p AND status='approved' ORDER BY created_at DESC", {"p": pid}):
        models.setdefault(m["task"], m)
    if "crop_type" not in models and not models:
        raise ValueError("No approved model yet. An analyst trains a version and an officer approves it in AI Model Studio (Advanced).")
    weather = (roles.get("weather") or [None])[0]
    soil = [d["id"] for d in roles.get("soil", [])]
    dcs = (roles.get("dcs") or [None])[0]
    job.summary.update({"models": {t: {"id": m["id"], "name": m["name"]} for t, m in models.items()}, "inputs": {
        "parcels": parcels["name"], "rasters": len(rasters), "weather": weather["name"] if weather else None, "dcs": dcs["name"] if dcs else None}})
    job.stage_done(f"{len(rasters)} raster(s), {parcels['name']}, {len(models)} approved model(s)")

    # ------------------------------------------------------------------ 2. coverage
    job.stage("coverage")
    aoi = _aoi_for(job, parcels)
    ab = loads(aoi["bbox"], None)
    overlapping = []
    for d in rasters.values():
        b = loads(d["meta"], {}).get("bounds")
        if b and ab and not (b[2] < ab[0] or b[0] > ab[2] or b[3] < ab[1] or b[1] > ab[3]):
            overlapping.append(d["id"])
        else:
            job.warn(f"{d['name']} does not overlap the study area and is left out.")
    if not overlapping:
        raise ValueError("None of the uploaded rasters overlaps the study area.")
    job.summary["aoi"] = {"id": aoi["id"], "name": aoi["name"], "area_ha": round(aoi["area_m2"] / 1e4, 1)}
    job.stage_done(f"{len(overlapping)} raster(s) cover {aoi['name']} ({aoi['area_m2'] / 1e4:,.0f} ha)")

    # ------------------------------------------------------------------ 3. features (reused when nothing changed)
    job.stage("features")
    last = db.one("SELECT * FROM processing_jobs WHERE project_id=:p AND kind='parcel_features' AND status='succeeded' ORDER BY finished_at DESC", {"p": pid})
    want = {"aoi_id": aoi["id"], "parcels_dataset_id": parcels["id"], "raster_ids": sorted(overlapping),
            "weather_dataset_id": weather["id"] if weather else None, "soil_ids": sorted(soil), "id_field": None}
    fj = None
    if last:
        c = loads(last["config"], {})
        same = (c.get("parcels_dataset_id") == want["parcels_dataset_id"] and sorted(c.get("raster_ids") or []) == want["raster_ids"]
                and c.get("aoi_id") == want["aoi_id"] and c.get("weather_dataset_id") == want["weather_dataset_id"])
        if same:
            fj = last
            job.stage_done(f"Features are current (computed {last['finished_at'][:16].replace('T', ' ')}), reused", skipped=True)
    if not fj:
        fj = _child(job, "parcel_features", want, "Parcel feature engineering", aoi)
        s = loads(fj["summary"], {})
        job.stage_done(f"{s.get('parcels', '?')} parcels · {s.get('feature_count', '?')} features")
    job.summary["features_job_id"] = fj["id"]

    # ------------------------------------------------------------------ 4–5. prediction (classification, then outputs)
    job.stage("classify")
    flags = {"moved": False}

    def follow(child):
        if not flags["moved"] and getattr(child, "current", None) in ("health", "write"):
            flags["moved"] = True
            job.stage_done("Crop classes estimated for every parcel")
            job.stage("outputs")
    pj = _child(job, "predict", {"features_job_id": fj["id"], "model_ids": {t: m["id"] for t, m in models.items()}, "min_valid_fraction": 0.6},
                "Crop intelligence predictions", on_stage=follow)
    if not flags["moved"]:
        job.stage_done("Crop classes estimated for every parcel"); job.stage("outputs")
    ps = loads(pj["summary"], {})
    job.summary["predict_job_id"] = pj["id"]
    job.stage_done(f"{ps.get('parcels', '?')} parcels: crop, confidence, vigour and water-stress signals")

    # ------------------------------------------------------------------ 6. verification
    job.stage("verify")
    if dcs:
        vj = _child(job, "verify", {"predict_job_id": pj["id"], "dcs_dataset_id": dcs["id"], "crop_mapping": {}, "thresholds": {}}, "DCS verification")
        vs = loads(vj["summary"], {})
        job.summary["verify_job_id"] = vj["id"]; job.summary["verification_run_id"] = vs.get("run_id")
        oc = vs.get("outcomes") or {}
        job.stage_done(", ".join(f"{v} {k.replace('_', ' ')}" for k, v in oc.items()) or "Verification done")
    else:
        job.stage_done("No DCS declarations uploaded, so verification was skipped", skipped=True)

    # ------------------------------------------------------------------ 7. satellite layers
    job.stage("visuals")
    made = []
    names = available_layers(fj)
    for k, nm in enumerate(names):
        try:
            render_layer(fj, nm)
            made.append(nm)
        except Exception as e:                                               # noqa: BLE001
            job.warn(f"Layer {nm} could not be drawn: {e}")
        job.stage_progress((k + 1) / max(1, len(names)))
    job.summary["layers"] = made
    job.stage_done(f"{len(made)} satellite layer(s): {', '.join(LAYER_LABEL[n] for n in made) or 'none'}")


G.register_pipeline("run_model", STAGES, WEIGHTS, run_model)


# =================================================================================================== satellite layers
LAYER_LABEL = {"true_colour": "True colour", "false_colour": "False colour", "NDVI": "NDVI", "NDWI": "NDWI", "NDRE": "NDRE",
               "NDMI": "NDMI", "BSI": "BSI", "VV": "Sentinel-1 VV", "VH": "Sentinel-1 VH"}
LAYER_NEED = {"true_colour": ("B04", "B03", "B02"), "false_colour": ("B08", "B04", "B03"), "NDVI": ("B08", "B04"), "NDWI": ("B03", "B08"),
              "NDRE": ("B8A", "B05"), "NDMI": ("B08", "B11"), "BSI": ("B11", "B04", "B08", "B02")}
RAMPS = {  # value range and colour stops
    "NDVI": ((-0.2, 0.9), [(-0.2, (166, 124, 82)), (0.15, (231, 214, 166)), (0.35, (186, 214, 120)), (0.6, (84, 168, 72)), (0.9, (16, 94, 46))]),
    "NDWI": ((-0.6, 0.4), [(-0.6, (178, 140, 96)), (-0.2, (238, 232, 210)), (0.0, (160, 205, 230)), (0.4, (22, 92, 168))]),
    "NDRE": ((-0.1, 0.6), [(-0.1, (186, 150, 110)), (0.15, (240, 226, 170)), (0.35, (122, 190, 110)), (0.6, (20, 110, 70))]),
    "NDMI": ((-0.4, 0.5), [(-0.4, (176, 92, 40)), (-0.1, (240, 210, 150)), (0.1, (150, 200, 220)), (0.5, (30, 80, 160))]),
    "BSI": ((-0.4, 0.3), [(-0.4, (40, 120, 70)), (-0.1, (220, 225, 200)), (0.1, (214, 170, 120)), (0.3, (140, 80, 40))]),
    "VV": ((-22.0, -4.0), [(-22.0, (12, 18, 28)), (-14.0, (90, 100, 120)), (-4.0, (236, 240, 246))]),
    "VH": ((-28.0, -10.0), [(-28.0, (12, 18, 28)), (-20.0, (90, 100, 120)), (-10.0, (236, 240, 246))]),
}


def _layer_dir(fj: dict) -> Path:
    return G.job_dir(fj["workspace_id"], fj["id"]) / "layers"


def _sources(fj: dict):
    """The feature run's rasters: optical bands by name (one grid) and Sentinel-1 polarisations."""
    from ..geo import raster as R
    cfg = loads(fj["config"], {})
    rows = [db.one("SELECT * FROM geo_datasets WHERE id=:id", {"id": i}) for i in cfg.get("raster_ids", [])]
    rows = [r for r in rows if r and r["status"] == "ready" and os.path.exists(r["storage_path"])]
    info_by = {}
    for r in rows:
        with R.Raster(r["storage_path"]) as rr:
            i = rr.info
        info_by[r["id"]] = (i, (i.width, i.height, tuple(i.transform.to_list()), json.dumps(i.crs.to_dict())))
    optical = PL._optical_sources(rows, info_by)
    bands = {}
    if optical:
        for nm, r, bi, i in optical[0]["bands"]:
            bands[nm] = (r, bi, i)
    sar = {}
    for r in rows:
        i = info_by[r["id"]][0]
        names = PL._stage_names(i.band_names or [r["name"]])
        for bi, nm in enumerate(names):
            pol = "VV" if "VV" in nm and "VH" not in nm else "VH" if "VH" in nm else None
            if pol is None and i.bands == 1:
                low = (r["name"] or "").lower()
                pol = "VV" if low.endswith("vv") else "VH" if low.endswith("vh") else None
            if pol and pol not in sar:
                sar[pol] = (r, bi, i)
    return bands, sar


def available_layers(fj: dict) -> list:
    bands, sar = _sources(fj)
    out = [k for k, need in LAYER_NEED.items() if all(b in bands for b in need)]
    out += [p for p in ("VV", "VH") if p in sar]
    return out


def _read(src, max_dim: int = 1400):
    from ..geo import raster as R
    r, bi, i = src
    step = max(1, int(np.ceil(max(i.width, i.height) / max_dim)))
    with R.Raster(r["storage_path"]) as rr:
        a = rr.read(0, i.height, 0, i.width, step=step, bands=[bi])[0]
    ok = R.valid_mask(a[None], i.nodata)
    sc = (i.scales or [None] * i.bands)[bi]; of = (i.offsets or [None] * i.bands)[bi]
    v = a.astype("float32") * float(sc if sc is not None else 1.0) + float(of if of is not None else 0.0)
    return v, ok, step, i


def render_layer(fj: dict, name: str) -> dict:
    """Render one layer (cached). Returns {file, corners, label, legend}."""
    from ..geo import preview as P
    d = _layer_dir(fj); d.mkdir(parents=True, exist_ok=True)
    meta_p = d / f"{name}.json"; png_p = d / f"{name}.png"
    if meta_p.exists() and png_p.exists():
        return json.loads(meta_p.read_text())
    bands, sar = _sources(fj)
    if name in ("VV", "VH"):
        if name not in sar:
            raise ValueError(f"No Sentinel-1 {name} band in this run.")
        v, ok, step, i = _read(sar[name])
        pos = v[ok & (v > 0)]
        linear = pos.size and np.nanpercentile(pos, 95) < 3.0
        v = 10 * np.log10(np.clip(v, 1e-5, None)) if linear else v
        valid = ok
    else:
        need = LAYER_NEED.get(name)
        if not need or not all(b in bands for b in need):
            raise ValueError(f"The bands for {name} are not in this run.")
        arrs = {}; valid = None; step = 1; i = None
        for b in set(need) | ({"SCL"} if "SCL" in bands else set()):
            a, ok, step, ii = _read(bands[b])
            if b == "SCL":
                scl = a; continue
            arrs[b] = a; i = ii
            valid = ok if valid is None else valid & ok
        if "SCL" in bands:
            valid = valid & ~np.isin(scl.astype(int), list(PL.SCL_INVALID))
    h, w = v.shape if name in ("VV", "VH") else next(iter(arrs.values())).shape
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    legend = None
    if name in ("true_colour", "false_colour"):
        for k, b in enumerate(LAYER_NEED[name]):
            rgba[..., k], _ = P._stretch(arrs[b], valid)
    else:
        if name not in ("VV", "VH"):
            with np.errstate(invalid="ignore", divide="ignore"):
                v = PL.INDICES[name][0](arrs)
        (lo, hi), stops = RAMPS[name]
        rgba[..., :3] = P._ramp(np.clip(np.nan_to_num(v, nan=lo), lo, hi), stops)
        legend = {"min": lo, "max": hi, "stops": [[s[0], "#%02x%02x%02x" % s[1]] for s in stops], "unit": "dB" if name in ("VV", "VH") else ""}
        valid = valid & np.isfinite(v)
    rgba[..., 3] = np.where(valid, 255, 0).astype(np.uint8)
    src_i = (sar[name] if name in ("VV", "VH") else bands[LAYER_NEED[name][0]])[2]
    corners = P.warp_rgba(rgba, src_i, step, str(png_p))
    cfg = loads(fj["config"], {})
    names = [db.scalar("SELECT name AS n FROM geo_datasets WHERE id=:id", {"id": x}) for x in cfg.get("raster_ids", [])]
    from .greenness import _date_in
    out = {"name": name, "label": LAYER_LABEL[name], "file": png_p.name, "corners": corners, "legend": legend,
           "date": _date_in(*names), "masked": "SCL" in bands and name not in ("VV", "VH")}
    meta_p.write_text(json.dumps(out))
    return out
