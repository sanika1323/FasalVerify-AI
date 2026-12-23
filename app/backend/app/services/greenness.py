"""The "greenness" job: leaf area, canopy chlorophyll and NDVI per parcel, from the project's own Sentinel-2 scene and parcels.

It reuses the inputs of a finished parcel feature run (scene, parcels, confirmed area), and changes nothing in it.
Values are model estimates, never a diagnosis; parcels without enough clean pixels get no value.
"""
from __future__ import annotations

import csv
import json
import re
from collections import Counter
from datetime import date

import numpy as np

from ..db import db, loads
from . import canopy as C
from . import geodata as G
from . import pipelines as PL

STAGES = [("validation", "Validate the scene and parcels"), ("pixels", "Read clean pixels inside each parcel"), ("model", "Train the leaf area and chlorophyll model (GPR)"),
          ("estimate", "Estimate leaf area and chlorophyll"), ("write", "Write results")]
WEIGHTS = {"validation": 5, "pixels": 15, "model": 60, "estimate": 15, "write": 5}
NEEDED = (*C.BANDS, "B08")
BARE_NDVI, SOIL_NDVI, MIN_PIXELS, MIN_SOIL_PIXELS = 0.25, 0.22, 5, 30
MAX_PIXELS_PER_PARCEL = 400   # keeps very large parcels quick; the median barely changes
LAND_CLASSES = (4, 5)         # Sentinel-2 scene classes: vegetation, bare soil
DATE_RE = re.compile(r"(?<!\d)(20\d\d)[-_]?(0[1-9]|1[0-2])[-_]?(0[1-9]|[12]\d|3[01])(?!\d)")


# =================================================================================================== inputs
def _date_in(*texts) -> str | None:
    for t in texts:
        for m in DATE_RE.finditer(str(t or "")):
            try:
                return date(int(m[1]), int(m[2]), int(m[3])).isoformat()
            except ValueError:
                continue
    return None


def _open_sources(rasters: list) -> tuple[list, dict]:
    from ..geo import raster as R
    info = {}
    for r in rasters:
        with R.Raster(r["storage_path"]) as rr:
            i = rr.info
            if i.usable:
                info[r["id"]] = (i, (i.width, i.height, tuple(i.transform.to_list()), json.dumps(i.crs.to_dict())))
    return PL._optical_sources([r for r in rasters if r["id"] in info], info), info


def _choose_scene(sources: list) -> tuple[dict | None, list]:
    """The first optical scene with every needed band, else the bands missing from the best one."""
    gaps = [(s, [b for b in NEEDED if b not in {x[0] for x in s["bands"]}]) for s in sources]
    whole = next((s for s, missing in gaps if not missing), None)
    return whole, [] if whole else min((m for _, m in gaps), key=len, default=list(NEEDED))


def options(project_id: str) -> dict:
    """Whether the job can run on this project's data, and what it would use."""
    fj = db.one("SELECT * FROM processing_jobs WHERE project_id=:p AND kind='parcel_features' AND status='succeeded' ORDER BY finished_at DESC LIMIT 1", {"p": project_id})
    out = {"ready": False, "reason": None, "features_job_id": None, "scene": None, "image_date": None, "preview": None}
    if not fj:
        return {**out, "reason": "Run parcel feature engineering first: it links your satellite image to your parcels."}
    ids = loads(fj["config"], {}).get("raster_ids", [])
    found = {d["id"]: d for d in (db.one("SELECT * FROM geo_datasets WHERE id=:id AND project_id=:p", {"id": i, "p": project_id}) for i in ids) if d and d["status"] == "ready"}
    try:
        scene, missing = _choose_scene(_open_sources([found[i] for i in ids if i in found])[0])
    except Exception:                                            # noqa: BLE001  (a moved or unreadable file must not break the page)
        return {**out, "reason": "The satellite image of the latest feature run can no longer be read. Upload it again and run feature engineering."}
    if not scene:
        return {**out, "reason": f"The latest feature run has no Sentinel-2 scene with every needed band. Missing: {', '.join(missing)}."}
    first = scene["bands"][0][1]
    preview = loads(first["meta"], {}).get("preview") or {}
    parents = [db.scalar("SELECT filename AS f FROM geo_datasets WHERE id=:id", {"id": i}) for i in loads(first.get("derived_from"), None) or []]
    return {"ready": True, "reason": None, "features_job_id": fj["id"], "scene": scene["label"], "image_date": _date_in(first["name"], first["filename"], *parents),
            "preview": {"dataset_id": first["id"], "corners": preview["corners"]} if preview.get("corners") and len({b[1]["id"] for b in scene["bands"]}) == 1 else None}


def _read_scene(job, scene: dict) -> tuple[dict, np.ndarray]:
    """Reflectance per band and the mask of clean land pixels."""
    from ..geo import raster as R
    arrays, valid, scl = {}, None, None
    for name, r, index, i in scene["bands"]:
        if name not in NEEDED and name != "SCL":
            continue
        with R.Raster(r["storage_path"]) as rr:
            a = rr.read(0, i.height, 0, i.width, bands=[index])[0]
        ok = R.valid_mask(a[None], i.nodata)
        valid = ok if valid is None else valid & ok
        if name == "SCL":
            scl = a
            continue
        scale, offset = (i.scales or [None] * i.bands)[index], (i.offsets or [None] * i.bands)[index]
        if scale is None and np.issubdtype(a.dtype, np.integer):
            scale = 0.0001
            if name == "B04":
                job.warn("The image does not state its scale, so Sentinel-2's standard 0.0001 was used.")
        arrays[name] = a.astype("float32") * float(1.0 if scale is None else scale) + float(offset or 0.0)
    if scl is None:
        job.warn("The scene has no SCL band, so clouds could not be removed. Cloudy parcels will be wrong.")
    else:
        valid = valid & np.isin(scl, LAND_CLASSES)
    valid = valid & np.all([(a > 0) & (a < 1.5) for a in arrays.values()], axis=0)
    return arrays, valid


# =================================================================================================== the job
def _quality(pixels: int, ndvi: float, unusual: float) -> str:
    rules = (("no_data", pixels == 0), ("few_pixels", pixels < MIN_PIXELS), ("bare_or_sparse", ndvi < BARE_NDVI), ("unusual", unusual > 0.5))
    return next((name for name, applies in rules if applies), "ok")


def run_greenness(job) -> None:
    from scipy.ndimage import maximum_filter, minimum_filter
    cfg = job.config
    job.stage("validation")
    fj = PL._features_job(job, cfg["features_job_id"]); fcfg = loads(fj["config"], {})
    pdset = PL._ds(job, fcfg["parcels_dataset_id"])
    parcel_file = PL.Path(PL._features_file(fj)).parent / "parcels_with_features.geojson"
    if not parcel_file.exists():
        raise ValueError("The parcels of that feature run are missing. Run parcel feature engineering again.")
    parcels = json.load(open(parcel_file, encoding="utf-8"))["features"]
    sources, info = _open_sources([PL._ds(job, i) for i in fcfg.get("raster_ids", [])])
    scene, missing = _choose_scene(sources)
    if not scene:
        raise ValueError(f"Leaf area and chlorophyll need these Sentinel-2 bands, which the feature run does not have: {', '.join(missing)}.")
    day = date.fromisoformat(cfg["image_date"])
    latitude = float(np.mean([PL._centroid(p["geometry"])[1] for p in parcels]))
    sun = C.solar_zenith(day, latitude)
    if sun > 70:
        raise ValueError(f"The sun would be too low for this method on {day} at this place ({sun:.0f}° from overhead). Check the image date.")
    job.log(f"Scene: {scene['label']}, {day}. Sun about {sun:.1f}° from overhead, assuming the usual 10:30 pass.")
    job.stage_done(f"{len(parcels)} parcels · {scene['label']}")

    job.stage("pixels")
    n = len(parcels); grid = info[scene["bands"][0][1]["id"]][0]
    bands, valid = _read_scene(job, scene)
    job.stage_progress(0.5)
    zones = PL._zones(grid, parcels, [])
    inside = (zones >= 0) & (maximum_filter(zones, 3) == minimum_filter(zones, 3)) & valid   # edge pixels mix two fields, so they are left out
    where = np.flatnonzero(inside.ravel()); owner = zones.ravel()[where]
    if not len(where):
        raise ValueError("No parcel has clean pixels in this scene. It may be cloudy, or the parcels may lie outside it.")
    shuffled = np.random.default_rng(C.SEED).permutation(len(where)); by_parcel = shuffled[np.argsort(owner[shuffled], kind="stable")]
    starts = np.searchsorted(owner[by_parcel], np.arange(n)); rank = np.arange(len(by_parcel)) - starts[owner[by_parcel]]
    counts = np.bincount(owner, minlength=n)
    keep = by_parcel[rank < MAX_PIXELS_PER_PARCEL]; where, owner = where[keep], owner[keep]
    sampled = {b: a.ravel()[where].astype(float) for b, a in bands.items()}
    ndvi = C._ratio(sampled["B08"], sampled["B04"])
    if np.median(sampled["B04"]) > 0.1 and np.percentile(np.minimum(sampled["B03"], sampled["B04"]), 1) > 0.095:
        job.warn("Reflectance looks about 0.1 too high everywhere. Some Sentinel-2 files need 1000 subtracted first; if yours does, these results are not reliable.")
    bare = ndvi < SOIL_NDVI
    if bare.sum() >= MIN_SOIL_PIXELS:
        soils = np.column_stack([sampled[b][bare] for b in C.BANDS]); soil_note = f"{int(bare.sum()):,} bare-soil pixels from this image"
    else:
        soils = C.default_soil(); soil_note = "a standard dry soil"
        job.warn("The image has too few bare fields to learn the local soil colour, so a standard dry soil was used. Estimates for thin crops are less certain.")
    job.stage_done(f"{int((counts > 0).sum())} of {n} parcels have clean pixels")

    job.stage("model")
    try:
        model = C.build_model(soils, sun, job.stage_progress)
    except ImportError as e:
        raise ValueError("The PROSAIL package is not installed on the server. Run: pip install -r backend/requirements.txt") from e
    job.log(f"GPR trained on {int(C.SAMPLES * (1 - C.TEST_SHARE))} simulated canopies over {soil_note}. On {int(C.SAMPLES * C.TEST_SHARE)} unseen simulated canopies: "
            + "; ".join(f"{t} RMSE {s['rmse']}, R² {s['r2']}" for t, s in model.scores.items()) + ". This is not field accuracy.")
    job.stage_done(f"Tested on simulated crops: leaf area R² {model.scores['lai']['r2']}, chlorophyll R² {model.scores['chlorophyll']['r2']}")

    job.stage("estimate")
    x = C.feature_matrix(sampled)
    per_pixel = {"ndvi": ndvi, "unusual": (~model.familiar(x)).astype(float)}
    for k, t in enumerate(C.TARGETS):
        per_pixel[t], per_pixel[f"{t}_sd"] = model.predictors[t](x)
        job.stage_progress((k + 1) / len(C.TARGETS))
    order = np.argsort(owner, kind="stable"); cuts = np.searchsorted(owner[order], np.arange(n + 1))
    rows = []
    for k, p in enumerate(parcels):
        members = order[cuts[k]:cuts[k + 1]]
        got = {c: float(np.median(v[members])) if len(members) else None for c, v in per_pixel.items() if c != "unusual"}
        unusual = float(per_pixel["unusual"][members].mean()) if len(members) else 0.0
        rows.append({"parcel_id": str(p["properties"]["parcel_id"]), "area_ha": p["properties"].get("area_ha"), **{c: None if v is None else round(v, 3) for c, v in got.items()},
                     "pixels": int(counts[k]), "quality": _quality(int(counts[k]), got["ndvi"] if got["ndvi"] is not None else 0.0, unusual)})
    job.stage_done(f"{sum(r['lai'] is not None for r in rows)} parcels estimated")

    job.stage("write")
    job.dir.mkdir(parents=True, exist_ok=True)
    table = job.dir / "greenness.csv"
    with open(table, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
    shapes = job.dir / "parcels_greenness.geojson"
    with open(shapes, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": [{"type": "Feature", "properties": r, "geometry": p["geometry"]} for r, p in zip(rows, parcels)]}, f, separators=(",", ":"))
    good = [r for r in rows if r["quality"] == "ok"]
    known = {c: [r[c] for r in rows if r[c] is not None] for c in ("ndvi", *C.TARGETS)}
    job.summary.update({
        "parcels": n, "parcels_dataset": pdset["name"], "scene": scene["label"], "image_date": day.isoformat(), "sun_zenith": round(sun, 1), "features_job_id": fj["id"],
        "quality": dict(Counter(r["quality"] for r in rows)), "estimated": len(known["lai"]), "good": len(good),
        "median": {c: round(float(np.median([r[c] for r in good])), 3) if good else None for c in ("ndvi", *C.TARGETS)},
        "limits": {c: max(0.05, round(float(np.quantile(v, 0.98)), 2)) for c, v in known.items()},
        "soil": soil_note, "scores_on_simulated_crops": model.scores, "note": "Model estimates, not checked in the field."})
    PL._output(job, table, "greenness", f"Leaf area, chlorophyll and NDVI for {n} parcels")
    PL._output(job, shapes, "map", "Parcels with leaf area and chlorophyll (GeoJSON)")
    job.stage_done("Results written")


G.register_pipeline("greenness", STAGES, WEIGHTS, run_greenness)
