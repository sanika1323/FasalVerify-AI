"""Project processing pipelines beyond AOI clipping: scene stacking, parcel feature engineering, model training,
prediction with health indicators, and DCS verification. Each runs as a real background job with stages, progress,
logs and outputs (see geodata._Job); derived files are registered as datasets with lineage.
"""
from __future__ import annotations

import csv
import json
import math
import os
import re
import shutil
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

from ..db import db, dumps, loads
from ..util import new_id, now_iso
from . import geodata as G
from . import ml as ML

# =================================================================================================== helpers
def _ds(job, did: str) -> dict:
    d = db.one("SELECT * FROM geo_datasets WHERE id=:id AND project_id=:p", {"id": did, "p": job.project_id})
    if not d:
        raise ValueError(f"Dataset {did} is not part of this project.")
    if d["status"] != "ready":
        raise ValueError(f"{d['name']} is not ready ({d['status']}).")
    return d


def _register_derived(job, name: str, src_path: str, ext: str, derived_from: list, role: str | None = None) -> str:
    did = new_id("dst")
    folder = G.ws_dir(job.wid) / "datasets" / did
    folder.mkdir(parents=True, exist_ok=True)
    dest = folder / ("source" + ext)
    shutil.copyfile(src_path, dest)
    t = now_iso()
    category = "raster" if ext in G.RASTER_EXT else "vector" if ext in G.VECTOR_EXT else "table"
    db.insert("geo_datasets", {"id": did, "workspace_id": job.wid, "project_id": job.project_id, "name": name[:120], "filename": name + ext,
                               "ext": ext, "size_bytes": os.path.getsize(dest), "sha256": None, "category": category, "kind_label": None,
                               "status": "inspecting", "error": None, "meta": "{}", "storage_path": str(dest),
                               "created_by": job.row["created_by"], "created_at": t, "updated_at": t, "role": role,
                               "origin": "derived", "derived_from": dumps(derived_from), "job_id": job.id})
    G.inspect_dataset(did)
    return did


def _output(job, path: Path, role: str, label: str, extra: dict | None = None) -> dict:
    o = {"file": path.name, "path": str(path), "role": role, "label": label, "size_bytes": path.stat().st_size, "sha256": G._sha256(str(path))}
    o.update(extra or {})
    job.outputs.append(o)
    return o


def _point_in_ring(x, y, ring) -> bool:
    inside = False
    n = len(ring)
    for i in range(n - 1):
        x0, y0 = ring[i][:2]; x1, y1 = ring[i + 1][:2]
        if (y0 > y) != (y1 > y) and x < (x1 - x0) * (y - y0) / ((y1 - y0) or 1e-300) + x0:
            inside = not inside
    return inside


def _in_geom(x, y, geom) -> bool:
    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"] if geom["type"] == "MultiPolygon" else []
    for poly in polys:
        if poly and _point_in_ring(x, y, poly[0]) and not any(_point_in_ring(x, y, h) for h in poly[1:]):
            return True
    return False


def _centroid(geom) -> tuple[float, float]:
    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
    ring = max((p[0] for p in polys), key=len)
    a = cx = cy = 0.0
    for (x0, y0), (x1, y1) in zip(ring[:-1], ring[1:]):
        c = x0 * y1 - x1 * y0
        a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c
    if abs(a) < 1e-18:
        xs = [p[0] for p in ring]; ys = [p[1] for p in ring]
        return sum(xs) / len(xs), sum(ys) / len(ys)
    return cx / (3 * a), cy / (3 * a)


def _features_path(d: dict) -> Path:
    return Path(d["storage_path"]).parent / "features.geojson"


def _id_field(features: list, preferred: str | None = None) -> str:
    """The parcel identifier column: preferred if given, else a column whose values are present and unique,
    favouring names such as parcel_id / farm_id / plot_id. Placeholder values ("Not available") disqualify a column."""
    keys = list((features[0].get("properties") or {}).keys()) if features else []
    if preferred and preferred in keys:
        return preferred
    n = len(features)
    def unique(k):
        vals = [str((f.get("properties") or {}).get(k) or "").strip() for f in features]
        return all(vals) and len(set(vals)) == n
    rank = lambda k: (0 if k.lower() in ("parcel_id", "parcelid") else 1 if any(w in k.lower() for w in ("parcel", "farm", "plot", "field")) and "id" in k.lower()
                      else 2 if k.lower() in ("id", "uid", "fid") or k.lower().endswith("_id") else 3 if any(w in k.lower() for w in ("survey", "gat", "khasra")) else 9)
    for k in sorted(keys, key=rank):
        if rank(k) < 9 and unique(k):
            return k
    return next((k for k in keys if unique(k)), keys[0] if keys else "")


def _stage_names(names: list[str]) -> list[str]:
    return [str(n or "").strip().upper() for n in names]


# =================================================================================================== stack
STACK_STAGES = [("validation", "Check the band files share one grid"), ("read", "Read bands"), ("write", "Write multiband GeoTIFF"),
                ("prepare", "Inspect and preview the new scene")]
STACK_W = {"validation": 5, "read": 50, "write": 30, "prepare": 15}


def run_stack(job) -> None:
    from ..geo import raster as R
    from ..geo.crs import from_epsg
    cfg = job.config
    job.stage("validation")
    rows = [_ds(job, did) for did in cfg["dataset_ids"]]
    if len(rows) < 2:
        raise ValueError("Choose at least two single-band rasters to stack.")
    metas = [loads(r["meta"], {}) for r in rows]
    ref = metas[0]
    for r, m in zip(rows, metas):
        if m.get("bands") != 1:
            raise ValueError(f"{r['name']} has {m.get('bands')} bands; only single-band files can be stacked.")
        if (m.get("width"), m.get("height")) != (ref.get("width"), ref.get("height")) or \
                any(abs(a - b) > 1e-9 for a, b in zip(m.get("transform") or [], ref.get("transform") or [])) or m.get("crs") != ref.get("crs"):
            raise ValueError(f"{r['name']} is on a different grid from {rows[0]['name']}. Use AOI processing to align them first.")
    names = cfg.get("band_names") or [r["name"] for r in rows]
    job.log(f"{len(rows)} files share a {ref['width']}×{ref['height']} grid ({ref['crs'].get('name', '')}).")
    job.stage_done(f"{len(rows)} bands on one grid")

    job.stage("read")
    arrs = []; dtypes = []; scales = []; offsets = []; citation = ""
    with R.Raster(rows[0]["storage_path"]) as r0:
        t = r0.info.transform; crs = r0.info.crs
    for i, r in enumerate(rows):
        with R.Raster(r["storage_path"]) as rr:
            a = rr.read(0, rr.info.height, 0, rr.info.width)[0]
            arrs.append(a); dtypes.append(a.dtype)
            scales.append((rr.info.scales or [None])[0]); offsets.append((rr.info.offsets or [None])[0])
            citation = citation or rr.info.citation
            nod = rr.info.nodata
        job.stage_progress((i + 1) / len(rows))
    dt = np.result_type(*dtypes)
    stack = np.stack([a.astype(dt) for a in arrs])
    job.stage_done(f"{len(rows)} bands read · {dt}")

    job.stage("write")
    job.dir.mkdir(parents=True, exist_ok=True)
    tmp = job.dir / "stack.tif"
    nodata = cfg.get("nodata", nod)
    R.write_geotiff(str(tmp), stack, t, crs, nodata=nodata, band_names=names,
                    scales=scales if any(s is not None for s in scales) else None,
                    offsets=offsets if any(o not in (None, 0.0) for o in offsets) else None, citation=citation)
    job.stage_done(f"{tmp.stat().st_size / 1e6:.1f} MB written")

    job.stage("prepare")
    did = _register_derived(job, cfg.get("name") or "Stacked scene", str(tmp), ".tif", [r["id"] for r in rows], cfg.get("role"))
    job.summary = {"dataset_id": did, "bands": names, "dtype": str(dt)}
    _output(job, tmp, "stack", f"{cfg.get('name') or 'Stacked scene'} ({len(names)} bands)", {"dataset_id": did})
    job.stage_done("Registered as a new dataset; the source files are unchanged")


# =================================================================================================== parcel features
FEAT_STAGES = [("validation", "Validate inputs"), ("zones", "Rasterise parcels"), ("optical", "Optical bands and indices"),
               ("radar", "Radar backscatter"), ("context", "Weather and soil context"), ("quality", "Quality checks"),
               ("write", "Write feature table")]
FEAT_W = {"validation": 5, "zones": 15, "optical": 30, "radar": 15, "context": 10, "quality": 10, "write": 15}

INDICES = {  # name: (formula, bands)
    "NDVI": (lambda b: (b["B08"] - b["B04"]) / (b["B08"] + b["B04"]), ("B08", "B04")),
    "NDRE": (lambda b: (b["B8A"] - b["B05"]) / (b["B8A"] + b["B05"]), ("B8A", "B05")),
    "NDMI": (lambda b: (b["B08"] - b["B11"]) / (b["B08"] + b["B11"]), ("B08", "B11")),
    "NDWI": (lambda b: (b["B03"] - b["B08"]) / (b["B03"] + b["B08"]), ("B03", "B08")),
    "BSI": (lambda b: ((b["B11"] + b["B04"]) - (b["B08"] + b["B02"])) / ((b["B11"] + b["B04"]) + (b["B08"] + b["B02"])), ("B11", "B04", "B08", "B02")),
    "EVI": (lambda b: 2.5 * (b["B08"] - b["B04"]) / (b["B08"] + 6 * b["B04"] - 7.5 * b["B02"] + 1.0), ("B08", "B04", "B02")),
}
SCL_INVALID = {0, 1, 3, 8, 9, 10, 11}   # no data, saturated, cloud shadow, cloud medium/high, cirrus, snow


def _zones(raster_info, parcels: list, ids: list) -> np.ndarray:
    """int32 grid: index of the parcel covering each pixel centre, -1 elsewhere."""
    from ..geo import raster as R
    from ..geo.crs import WGS84, transform as xform
    i = raster_info
    Z = np.full((i.height, i.width), -1, dtype=np.int32)
    for k, f in enumerate(parcels):
        for poly in R.polygons_of(f["geometry"]):
            rings_px = []
            for ring in poly:
                xs, ys = xform(WGS84, i.crs, np.array([p[0] for p in ring]), np.array([p[1] for p in ring]))
                c, r = i.transform.colrow(xs, ys)
                rings_px.append(np.stack([c, r], axis=1))
            allp = np.concatenate(rings_px)
            c0, r0 = int(max(0, math.floor(allp[:, 0].min()))), int(max(0, math.floor(allp[:, 1].min())))
            c1, r1 = int(min(i.width, math.ceil(allp[:, 0].max()) + 1)), int(min(i.height, math.ceil(allp[:, 1].max()) + 1))
            if c1 <= c0 or r1 <= r0:
                continue
            m = R.rasterize([rp - [c0, r0] for rp in rings_px], r1 - r0, c1 - c0)
            sub = Z[r0:r1, c0:c1]
            sub[m] = k
    return Z


def _zonal(values: np.ndarray, Z: np.ndarray, n: int, valid: np.ndarray):
    """Per-zone mean, std, median, count over valid pixels."""
    sel = (Z >= 0) & valid & np.isfinite(values)
    z = Z[sel]; v = values[sel].astype("float64")
    cnt = np.bincount(z, minlength=n).astype("float64")
    s = np.bincount(z, weights=v, minlength=n); s2 = np.bincount(z, weights=v * v, minlength=n)
    with np.errstate(invalid="ignore", divide="ignore"):
        mean = s / cnt; std = np.sqrt(np.maximum(s2 / cnt - mean ** 2, 0))
    med = np.full(n, np.nan)
    order = np.argsort(z, kind="stable"); zs = z[order]; vs = v[order]
    bounds = np.searchsorted(zs, np.arange(n + 1))
    for k in range(n):
        a, b = bounds[k], bounds[k + 1]
        if b > a:
            med[k] = np.median(vs[a:b])
    return mean, std, med, cnt


S2_BAND_RE = re.compile(r"^(B0[1-9]|B1[0-2]|B8A|SCL)$")


def _single_band_name(r, i) -> str:
    """Sentinel-2 band name of a single-band file: its stored band name, else its dataset name, else its file name."""
    cands = [(i.band_names or [""])[0], r.get("name") or "", Path(r.get("filename") or "").stem]
    for c in cands:
        c = str(c or "").strip().upper()
        if S2_BAND_RE.match(c):
            return c
    return ""


def _optical_sources(rasters, info_by) -> list:
    """Group what is selected into optical scenes. A stacked scene is one source; single-band files named B02…B12/B8A/SCL
    that share a grid are grouped into one virtual scene, so indices and SCL masking work without stacking first.
    A band already in a selected stack is not read again from a single file."""
    sources, singles = [], {}
    for r in rasters:
        i, key = info_by[r["id"]]
        if i.bands == 1:
            nm = _single_band_name(r, i)
            if nm:
                singles.setdefault(key, []).append((nm, r, 0, i))
            continue
        names = _stage_names(i.band_names or [])
        if any(nm in names for nm in ("B04", "B08", "B02", "B03")):
            sources.append({"label": r["name"], "key": key, "bands": [(nm, r, bi, i) for bi, nm in enumerate(names)]})
    covered = {b[0] for s_ in sources for b in s_["bands"]}
    for key, lst in singles.items():
        seen, keep = set(), []
        for b in lst:
            if b[0] not in covered and b[0] not in seen and b[0] not in ("B01", "B09"):
                seen.add(b[0]); keep.append(b)
        if any(b[0] != "SCL" for b in keep):
            keep.sort(key=lambda b: b[0])
            sources.append({"label": "Sentinel-2 band files (" + ", ".join(b[0] for b in keep) + ")", "key": key, "bands": keep})
    return sources


def run_parcel_features(job) -> None:
    from ..geo import raster as R
    cfg = job.config
    job.stage("validation")
    pdset = _ds(job, cfg["parcels_dataset_id"])
    fc = json.load(open(_features_path(pdset), encoding="utf-8"))
    feats = [f for f in fc["features"] if f.get("geometry") and f["geometry"]["type"] in ("Polygon", "MultiPolygon")]
    if not feats:
        raise ValueError(f"{pdset['name']} has no polygons.")
    idf = _id_field(feats, cfg.get("id_field"))
    aoi = job.aoi.get("geometry") if job.aoi else None
    parcels = []; ids = []
    for f in feats:
        cx, cy = _centroid(f["geometry"])
        if aoi and not _in_geom(cx, cy, aoi):
            continue
        parcels.append(f); ids.append(str(f["properties"].get(idf)))
    job.log(f"{len(feats)} parcels in {pdset['name']}; {len(parcels)} have their centre inside the area of interest. Identifier field: {idf}.")
    if not parcels:
        raise ValueError("No parcel lies inside the confirmed area of interest.")
    if len(set(ids)) != len(ids):
        job.warn(f"{len(ids) - len(set(ids))} duplicate parcel identifiers; later duplicates overwrite earlier ones in joins.")
    rasters = [_ds(job, did) for did in cfg.get("raster_ids", [])]
    if not rasters:
        raise ValueError("Choose at least one raster (optical or radar imagery).")
    n = len(parcels)
    from ..geo.vector import area_m2
    table = {"parcel_id": ids, "area_ha": [area_m2(p["geometry"]) / 1e4 for p in parcels]}
    cents = [_centroid(p["geometry"]) for p in parcels]
    table["centroid_lon"] = [c[0] for c in cents]; table["centroid_lat"] = [c[1] for c in cents]
    job.stage_done(f"{n} parcels · {len(rasters)} raster(s)")

    job.stage("zones")
    grids = {}
    info_by = {}
    for k, r in enumerate(rasters):
        with R.Raster(r["storage_path"]) as rr:
            i = rr.info
            if not i.usable:
                raise ValueError(f"{r['name']} cannot be used: {i.crs_error or 'not georeferenced'}.")
            key = (i.width, i.height, tuple(i.transform.to_list()), json.dumps(i.crs.to_dict()))
            info_by[r["id"]] = (i, key)
            if key not in grids:
                grids[key] = _zones(i, parcels, ids)
        job.stage_progress((k + 1) / len(rasters))
    cover = {key: np.bincount(Z[Z >= 0], minlength=n) for key, Z in grids.items()}
    job.stage_done(f"{len(grids)} grid(s); parcels cover {int(sum(c.sum() for c in cover.values())):,} pixels")

    valid_frac = np.ones(n); cloud_frac = np.zeros(n); pix = np.zeros(n)
    optical_done = radar_done = False
    job.stage("optical")
    sources = _optical_sources(rasters, info_by)
    for src in sources:
        Z = grids[src["key"]]
        arrs, valid, scl = {}, None, None
        for nm, r, bi, i in src["bands"]:
            with R.Raster(r["storage_path"]) as rr:
                a = rr.read(0, i.height, 0, i.width, bands=[bi])[0]
            ok = R.valid_mask(a[None], i.nodata)
            if nm == "SCL":
                scl = a; valid = ok if valid is None else valid & ok
                continue
            sc = (i.scales or [None] * i.bands)[bi]; of = (i.offsets or [None] * i.bands)[bi]
            arrs[nm] = a.astype("float32") * float(sc if sc is not None else 1.0) + float(of if of is not None else 0.0)
            valid = ok if valid is None else valid & ok
        if scl is not None:
            bad = np.isin(scl, list(SCL_INVALID))
            tot = np.bincount(Z[Z >= 0], minlength=n).astype(float)
            badc = np.bincount(Z[(Z >= 0) & bad], minlength=n).astype(float)
            with np.errstate(invalid="ignore", divide="ignore"):
                cloud_frac = np.where(tot > 0, badc / tot, 1.0)
            valid = valid & ~bad
            job.log(f"Scene classification (SCL) used to mask cloud, shadow and snow: {np.mean(cloud_frac > 0.3) * 100:.1f} % of parcels are >30 % masked.")
        else:
            job.warn(f"{src['label']} has no SCL band: clouds cannot be masked, so cloud cover is reported as unknown.")
            cloud_frac = np.full(n, np.nan)
        bands = {}
        for nm, v in arrs.items():
            if nm.startswith("TCI") or nm == "":
                continue
            bands[nm] = v
            mean, std, med, cnt = _zonal(v, Z, n, valid)
            table[f"S2_{nm}_mean"] = mean
        tot = np.bincount(Z[Z >= 0], minlength=n).astype(float)
        cnt_valid = np.bincount(Z[(Z >= 0) & valid], minlength=n).astype(float)
        with np.errstate(invalid="ignore", divide="ignore"):
            valid_frac = np.where(tot > 0, cnt_valid / tot, 0.0)
        pix = tot
        made = []
        for nm, (fn, need) in INDICES.items():
            if all(b in bands for b in need):
                with np.errstate(invalid="ignore", divide="ignore"):
                    v = fn(bands)
                mean, std, med, cnt = _zonal(v, Z, n, valid)
                table[f"{nm}_mean"] = mean; table[f"{nm}_std"] = std; table[f"{nm}_median"] = med
                made.append(nm)
        job.log(f"{src['label']}: {len(bands)} bands ({', '.join(sorted(bands))}); indices {', '.join(made) or 'none (needs B04 and B08 at least)'}.")
        optical_done = True
    if not optical_done:
        job.warn("No optical raster with Sentinel-2 band names (B02…B12) was selected, so no optical bands or indices (NDVI, NDMI…) were computed. "
                 "A true-colour TCI image is not enough: select the band files (B02…B12, SCL) or a stacked Sentinel-2 scene.")
    job.stage_done("Optical features computed" if optical_done else "No optical raster", skipped=not optical_done)

    job.stage("radar")
    sar = {}
    for r in rasters:
        i, key = info_by[r["id"]]
        names = _stage_names(i.band_names or [r["name"]])
        for bi, nm in enumerate(names):
            pol = "VV" if "VV" in nm and "VH" not in nm else "VH" if "VH" in nm else None
            if pol is None and i.bands == 1:
                low = r["name"].lower()
                pol = "VV" if low.endswith("vv") or low == "vv" else "VH" if low.endswith("vh") or low == "vh" else None
            if pol is None or pol in sar:
                continue
            with R.Raster(r["storage_path"]) as rr:
                a = rr.read(0, i.height, 0, i.width, bands=[bi])[0].astype("float32")
            valid = R.valid_mask(a[None], i.nodata) & (a > 0 if np.nanmedian(a[a != 0]) > 0 else np.ones_like(a, bool))
            linear = np.nanpercentile(a[valid], 95) < 3.0 if valid.any() else True
            db_ = 10 * np.log10(np.clip(a, 1e-5, None)) if linear else a
            mean, std, med, cnt = _zonal(db_, grids[key], n, valid)
            table[f"S1_{pol}_dB_mean"] = mean; table[f"S1_{pol}_dB_std"] = std
            sar[pol] = mean
            job.log(f"{r['name']}: {pol} backscatter {'converted from linear to dB' if linear else 'already in dB'}.")
    if "VV" in sar and "VH" in sar:
        table["S1_VH_VV_ratio_dB"] = sar["VH"] - sar["VV"]
        vv_l = 10 ** (sar["VV"] / 10); vh_l = 10 ** (sar["VH"] / 10)
        table["S1_RVI"] = 4 * vh_l / (vv_l + vh_l)
        radar_done = True
    elif sar:
        radar_done = True
    job.stage_done(f"{', '.join(sorted(sar)) or 'No'} polarisation(s)", skipped=not radar_done)

    job.stage("context")
    ctx = {}
    if cfg.get("weather_dataset_id"):
        w = _ds(job, cfg["weather_dataset_id"])
        ctx = weather_summary(w)
        for k, v in ctx.get("indicators", {}).items():
            table[f"ctx_{k}"] = [v] * n
        job.log(f"Weather ({w['name']}): {ctx.get('days', 0)} days, {ctx.get('period', '')}. Point data, so the same values apply to every parcel; "
                "they are kept as context and not used as model features.")
    for did in cfg.get("soil_ids", []):
        s = _ds(job, did)
        job.log(f"Soil raster {s['name']} sampled per parcel.")
        with R.Raster(s["storage_path"]) as rr:
            i = rr.info
            Z = _zones(i, parcels, ids)
            a = rr.read(0, i.height, 0, i.width)[0].astype("float32")
            mean, _, _, _ = _zonal(a, Z, n, R.valid_mask(a[None], i.nodata))
            table[f"SOIL_{G._slug(s['name'])}_mean"] = mean
    job.summary["weather"] = ctx
    job.stage_done("Weather summarised" if ctx else "No weather or soil data", skipped=not ctx and not cfg.get("soil_ids"))

    job.stage("quality")
    table["valid_fraction"] = valid_frac; table["cloud_fraction"] = cloud_frac; table["pixel_count"] = pix
    low = int(np.sum(valid_frac < 0.6)); tiny = int(np.sum(pix < 4))
    if low:
        job.warn(f"{low} parcel(s) have less than 60 % valid optical pixels; their optical indicators will be reported as unavailable.")
    if tiny:
        job.warn(f"{tiny} parcel(s) cover fewer than 4 pixels at 10 m and are too small to assess reliably.")
    job.summary["quality"] = {"parcels": n, "low_valid": low, "too_small": tiny,
                              "mean_valid_fraction": float(np.nanmean(valid_frac)), "cloudy_parcels": int(np.nansum(cloud_frac > 0.3))}
    job.stage_done(f"{n - low} of {n} parcels with ≥60 % valid pixels")

    job.stage("write")
    job.dir.mkdir(parents=True, exist_ok=True)
    cols = list(table.keys())
    path = job.dir / "parcel_features.csv"
    with open(path, "w", newline="", encoding="utf-8") as f:
        wr = csv.writer(f); wr.writerow(cols)
        for k in range(n):
            row = []
            for c in cols:
                v = table[c][k]
                if isinstance(v, (float, np.floating)):
                    row.append("" if not np.isfinite(v) else f"{float(v):.6g}")
                else:
                    row.append(v)
            wr.writerow(row)
    gj = job.dir / "parcels_with_features.geojson"
    keep = ["NDVI_mean", "NDMI_mean", "S1_VH_dB_mean", "valid_fraction", "area_ha"]
    out_feats = []
    for k, p in enumerate(parcels):
        props = {"parcel_id": ids[k]}
        for c in keep:
            if c in table:
                v = table[c][k]; props[c] = None if not np.isfinite(v) else round(float(v), 4)
        out_feats.append({"type": "Feature", "properties": props, "geometry": p["geometry"]})
    json.dump({"type": "FeatureCollection", "features": out_feats}, open(gj, "w"), separators=(",", ":"))
    feature_cols = ML.feature_columns(cols)
    job.summary.update({"parcels": n, "feature_count": len(feature_cols), "features": feature_cols, "id_field": idf,
                        "parcels_dataset_id": pdset["id"]})
    did = _register_derived(job, f"Parcel features — {pdset['name']}", str(path), ".csv",
                            [pdset["id"]] + [r["id"] for r in rasters] + ([cfg["weather_dataset_id"]] if cfg.get("weather_dataset_id") else []))
    job.summary["dataset_id"] = did
    _output(job, path, "features", f"Parcel feature table ({n} parcels × {len(feature_cols)} features)", {"dataset_id": did})
    _output(job, gj, "parcels", "Parcels with key indicators (GeoJSON)")
    job.stage_done(f"{len(feature_cols)} features for {n} parcels")


def weather_summary(d: dict) -> dict:
    from ..geo.tables import read_table
    header, rows = read_table(d["storage_path"], d["ext"])
    cols = {h.upper(): h for h in header}
    def col(name):
        h = cols.get(name)
        out = []
        for r in rows:
            try:
                v = float(r.get(h))
                out.append(np.nan if v <= -999 else v)
            except (TypeError, ValueError):
                out.append(np.nan)
        return np.array(out)
    import datetime as dt
    dates = []
    if "YEAR" in cols and "DOY" in cols:
        for r in rows:
            try:
                dates.append(dt.date(int(r[cols["YEAR"]]), 1, 1) + dt.timedelta(days=int(r[cols["DOY"]]) - 1))
            except (TypeError, ValueError):
                dates.append(None)
    out = {"days": len(rows), "indicators": {}, "series": {}}
    if dates and dates[0] and dates[-1]:
        out["period"] = f"{dates[0].isoformat()} to {dates[-1].isoformat()}"
        out["series"]["date"] = [d_.isoformat() if d_ else None for d_ in dates]
    rain_key = next((k for k in ("PRECTOTCORR", "PRECTOT", "RAIN", "RAINFALL", "PRCP") if k in cols), None)
    if rain_key:
        p = col(rain_key)
        out["series"]["rain_mm"] = [None if not np.isfinite(x) else round(float(x), 2) for x in p]
        out["indicators"]["rain_total_mm"] = round(float(np.nansum(p)), 1)
        last30 = p[-30:]
        out["indicators"]["rain_last30_mm"] = round(float(np.nansum(last30)), 1)
        dry = run = 0
        for x in p[-60:]:
            run = run + 1 if (np.isfinite(x) and x < 2.5) else 0
            dry = max(dry, run)
        out["indicators"]["longest_dry_spell_last60_days"] = dry
        if dates:
            monthly = defaultdict(float)
            for d_, x in zip(dates, p):
                if d_ and np.isfinite(x):
                    monthly[d_.strftime("%Y-%m")] += float(x)
            out["monthly_rain_mm"] = {k: round(v, 1) for k, v in sorted(monthly.items())}
    for key, name in (("T2M", "temp_mean_c"), ("T2M_MAX", "temp_max_c"), ("GWETROOT", "root_zone_wetness"), ("GWETTOP", "surface_wetness")):
        if key in cols:
            v = col(key)
            out["indicators"][name] = round(float(np.nanmean(v)), 3)
            out["indicators"][name + "_last30"] = round(float(np.nanmean(v[-30:])), 3)
            if key in ("T2M", "GWETROOT"):
                out["series"][name] = [None if not np.isfinite(x) else round(float(x), 3) for x in v]
    out["source"] = d["name"]
    return out


# =================================================================================================== training
TRAIN_STAGES = [("validation", "Validate inputs"), ("join", "Join labels to parcel features"), ("cv", "Spatial cross-validation"),
                ("fit", "Fit final model"), ("register", "Register model version")]
TRAIN_W = {"validation": 5, "join": 10, "cv": 55, "fit": 20, "register": 10}


def _features_job(job_or_pid, jid: str) -> dict:
    pid = job_or_pid.project_id if hasattr(job_or_pid, "project_id") else job_or_pid
    j = db.one("SELECT * FROM processing_jobs WHERE id=:id AND project_id=:p AND kind='parcel_features' AND status='succeeded'", {"id": jid, "p": pid})
    if not j:
        raise ValueError("Run parcel feature extraction first (or choose a successful feature run).")
    return j


def _features_file(j: dict) -> str:
    outs = loads(j["outputs"], [])
    o = next((o for o in outs if o["role"] == "features"), None)
    if not o or not os.path.exists(o["path"]):
        raise ValueError("The feature table of that run is missing.")
    return o["path"]


def run_train(job) -> None:
    import joblib
    cfg = job.config
    job.stage("validation")
    fj = _features_job(job, cfg["features_job_id"])
    header, frows = ML.read_features(_features_file(fj))
    lab = _ds(job, cfg["labels_dataset_id"])
    from ..geo.tables import read_table
    lh, lrows = read_table(lab["storage_path"], lab["ext"])
    col = cfg["label_column"]
    if col not in lh:
        raise ValueError(f"{lab['name']} has no column “{col}”. Columns: {', '.join(lh[:20])}.")
    algorithm = cfg.get("algorithm", "random_forest")
    params = {**ML.DEFAULT_PARAMS[algorithm], **(cfg.get("params") or {})}
    feats = cfg.get("features") or ML.feature_columns(header)
    feats = [f for f in feats if f in header]
    if not feats:
        raise ValueError("No usable feature columns were selected.")
    synthetic = bool(loads(lab["meta"], {}).get("synthetic"))
    if synthetic:
        job.warn(f"The labels in {lab['name']} are SYNTHETIC test data: metrics show the pipeline works, not real-world accuracy.")
    job.log(f"Algorithm: {ML.ALGORITHMS[algorithm]} · {len(feats)} features · label column “{col}”.")
    job.stage_done(f"{len(lrows)} label rows · {len(frows)} parcels with features")

    job.stage("join")
    by_id = {r["parcel_id"]: r for r in frows}
    id_col = next((c for c in lh if c.lower() in ("parcel_id", "parcelid", "parcel")), None)
    pairs = []; unmatched = 0; empty = 0
    if id_col:
        for r in lrows:
            y = str(r.get(col) or "").strip()
            if not y:
                empty += 1; continue
            f = by_id.get(str(r.get(id_col)))
            if f is None:
                unmatched += 1; continue
            pairs.append((f, y))
        how = f"by {id_col}"
    else:
        raise ValueError(f"{lab['name']} needs a parcel identifier column (parcel_id) to join observations to parcels.")
    min_valid = float(cfg.get("min_valid_fraction", 0.6))
    kept = [(f, y) for f, y in pairs if ML._num(f.get("valid_fraction")) >= min_valid]
    dropped = len(pairs) - len(kept)
    if unmatched:
        job.warn(f"{unmatched} observation(s) refer to parcels outside the feature run and were skipped.")
    if dropped:
        job.warn(f"{dropped} observation(s) were dropped because their parcels have <{min_valid:.0%} valid pixels.")
    if len(kept) < 20:
        if not pairs and lrows:
            ex_l = ", ".join(sorted({str(r.get(id_col)) for r in lrows[:200]})[:3])
            ex_f = ", ".join(list(by_id)[:3])
            raise ValueError(f"No label matched a parcel of the feature run: the labels use {id_col} values like {ex_l}, but the feature run's "
                             f"parcels are identified like {ex_f} (field “{loads(fj['summary'], {}).get('id_field')}”). Use labels made for the same "
                             "parcel file, or run feature engineering on the parcel file the labels refer to.")
        raise ValueError(f"Only {len(kept)} usable labelled parcels; at least 20 are needed to train and validate.")
    rows = [f for f, _ in kept]; y = np.array([y for _, y in kept])
    X = ML.matrix(rows, feats)
    groups = ML.spatial_groups(rows)
    job.summary["labels"] = {"joined": len(pairs), "used": len(kept), "unmatched": unmatched, "empty": empty, "dropped_low_valid": dropped,
                             "how": how, "classes": dict(Counter(y.tolist())), "spatial_blocks": int(len(set(groups.tolist())))}
    job.stage_done(f"{len(kept)} labelled parcels in {len(set(groups.tolist()))} spatial blocks")

    job.stage("cv")
    def prog(f, msg=None):
        if msg:
            job.log(msg)
        job.stage_progress(f)
    res = ML.train(X, y, groups, feats, algorithm, params, progress=prog)
    for w in res["warnings"]:
        job.warn(w)
    m = res["metrics"]
    job.stage_done(f"Accuracy {m['accuracy']:.3f} · macro F1 {m['macro_f1']:.3f} · κ {m['kappa']:.3f}")
    job.stage("fit"); job.stage_done(f"{len(res['classes'])} classes")

    job.stage("register")
    task = cfg["task"]
    version = (db.scalar("SELECT MAX(version) AS v FROM project_models WHERE project_id=:p AND task=:t", {"p": job.project_id, "t": task}) or 0) + 1
    mid = new_id("mdl")
    folder = G.ws_dir(job.wid) / "models" / mid
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / "model.joblib"
    joblib.dump({"model": res["model"], "medians": res["medians"], "features": feats, "classes": res["classes"], "task": task,
                 "algorithm": algorithm, "params": params, "version": version}, path)
    sha = G._sha256(str(path))
    name = cfg.get("name") or f"{task.replace('_', ' ').capitalize()} v{version}"
    training = {"features_job_id": fj["id"], "labels_dataset_id": lab["id"], "labels_name": lab["name"], "synthetic_labels": synthetic,
                **job.summary["labels"], "importance": res["importance"], "warnings": res["warnings"]}
    db.insert("project_models", {"id": mid, "project_id": job.project_id, "name": name, "version": version, "task": task, "algorithm": algorithm,
                                 "status": "trained", "label_column": col, "classes": dumps(res["classes"]), "features": dumps(feats),
                                 "params": dumps(G._jsonable(params)), "metrics": dumps(G._jsonable(m)), "training": dumps(G._jsonable(training)),
                                 "path": str(path), "sha256": sha, "job_id": job.id, "created_by": job.row["created_by"], "created_at": now_iso()})
    job.summary.update({"model_id": mid, "version": version, "metrics": {k: m[k] for k in ("accuracy", "balanced_accuracy", "macro_f1", "kappa")}})
    job.stage_done(f"{name} registered (awaiting approval)")


# =================================================================================================== prediction + health
PRED_STAGES = [("validation", "Validate approved models"), ("predict", "Estimate per parcel"), ("health", "Health indicators (FasalHealth)"),
               ("write", "Write predictions")]
PRED_W = {"validation": 5, "predict": 50, "health": 25, "write": 20}


def run_predict(job) -> None:
    import joblib
    cfg = job.config
    job.stage("validation")
    fj = _features_job(job, cfg["features_job_id"])
    header, frows = ML.read_features(_features_file(fj))
    models = []
    for task, mid in (cfg.get("model_ids") or {}).items():
        m = db.one("SELECT * FROM project_models WHERE id=:id AND project_id=:p", {"id": mid, "p": job.project_id})
        if not m:
            raise ValueError(f"Model {mid} is not part of this project.")
        if m["status"] != "approved":
            raise ValueError(f"{m['name']} is not approved. Only approved model versions may produce estimates.")
        if G._sha256(m["path"]) != m["sha256"]:
            raise ValueError(f"{m['name']}: the stored model file does not match its registered checksum.")
        models.append((task, m, joblib.load(m["path"])))
    if not models:
        raise ValueError("Choose at least one approved model.")
    job.log("Models: " + "; ".join(f"{m['name']} ({ML.ALGORITHMS.get(m['algorithm'], m['algorithm'])}, sha256 {m['sha256'][:12]}…)" for _, m, _ in models))
    job.stage_done(f"{len(models)} approved model(s)")

    job.stage("predict")
    n = len(frows)
    out = {"parcel_id": [r["parcel_id"] for r in frows]}
    min_valid = float(cfg.get("min_valid_fraction", 0.6))
    vf = np.array([ML._num(r.get("valid_fraction")) for r in frows])
    for k, (task, m, bundle) in enumerate(models):
        missing = [f for f in bundle["features"] if f not in header]
        if missing:
            raise ValueError(f"{m['name']} needs features that this run does not have: {', '.join(missing[:6])}.")
        X = ML.matrix(frows, bundle["features"])
        lab, conf, margin, P, classes = ML.predict(bundle, X)
        assess = vf >= min_valid
        out[f"{task}"] = [l if a else "" for l, a in zip(lab, assess)]
        out[f"{task}_confidence"] = np.where(assess, conf, np.nan)
        out[f"{task}_margin"] = np.where(assess, margin, np.nan)
        out[f"{task}_model"] = [f"{m['name']}"] * n
        job.log(f"{m['name']}: {Counter([l for l, a in zip(lab, assess) if a]).most_common()} · {int((~assess).sum())} parcel(s) not assessable (insufficient valid pixels).")
        job.stage_progress((k + 1) / len(models))
    job.stage_done(f"{n} parcels estimated")

    job.stage("health")
    ndvi = np.array([ML._num(r.get("NDVI_mean")) for r in frows]); ndmi = np.array([ML._num(r.get("NDMI_mean")) for r in frows])
    cloud = np.array([ML._num(r.get("cloud_fraction")) for r in frows])
    crop = out.get("crop_type") or [""] * n
    vig = np.full(n, "", dtype=object); wat = np.full(n, "", dtype=object); vz = np.full(n, np.nan)
    if np.isfinite(ndvi).any():
        for c in set(crop):
            sel = np.array([x == c for x in crop]) & np.isfinite(ndvi) & (vf >= min_valid)
            if c == "" or sel.sum() < 5:
                continue
            mu, sd = np.nanmedian(ndvi[sel]), np.nanstd(ndvi[sel]) or 1e-6
            vz[sel] = (ndvi[sel] - mu) / sd
        vig[:] = np.where(~np.isfinite(vz), "unavailable", np.where(vz < -1.0, "below crop median", np.where(vz > 1.0, "above crop median", "typical")))
    else:
        vig[:] = "unavailable"
    for k in range(n):
        if not np.isfinite(ndmi[k]) or vf[k] < min_valid or (np.isfinite(cloud[k]) and cloud[k] > 0.3):
            wat[k] = "unavailable (cloud or data limits)"
        else:
            wat[k] = ""
    ok = np.array([w == "" for w in wat])
    if ok.sum() >= 10:
        for c in set(crop):
            sel = ok & np.array([x == c for x in crop])
            if c == "" or sel.sum() < 5:
                for k in np.nonzero(sel)[0]:
                    wat[k] = "insufficient comparison parcels"
                continue
            p20 = np.nanpercentile(ndmi[sel], 20)
            for k in np.nonzero(sel)[0]:
                wat[k] = "possible water stress" if ndmi[k] < p20 - 0.02 else "no signal"
    out["vigour"] = list(vig); out["vigour_z"] = vz; out["water_stress_ndmi"] = list(wat)
    wsum = loads(fj["summary"], {}).get("weather") or {}
    ind = wsum.get("indicators") or {}
    drought = {"status": "unavailable", "reason": "No weather data in the feature run."}
    if ind:
        drought = {"status": "indicators only", "rain_last30_mm": ind.get("rain_last30_mm"), "rain_total_mm": ind.get("rain_total_mm"),
                   "longest_dry_spell_last60_days": ind.get("longest_dry_spell_last60_days"), "root_zone_wetness_last30": ind.get("root_zone_wetness_last30"),
                   "reason": "A drought classification needs a long-term rainfall normal, which was not provided; the raw indicators are shown instead."}
    job.summary["health"] = {"vigour": dict(Counter(vig.tolist())), "water_stress": dict(Counter(wat.tolist())), "drought": drought}
    job.stage_done("Vigour and NDMI water-stress signals per parcel; drought indicators at area level")

    job.stage("write")
    job.dir.mkdir(parents=True, exist_ok=True)
    cols = list(out.keys())
    path = job.dir / "predictions.csv"
    with open(path, "w", newline="", encoding="utf-8") as f:
        wr = csv.writer(f); wr.writerow(cols)
        for k in range(n):
            wr.writerow(["" if isinstance(out[c][k], (float, np.floating)) and not np.isfinite(out[c][k]) else
                         (f"{float(out[c][k]):.4f}" if isinstance(out[c][k], (float, np.floating)) else out[c][k]) for c in cols])
    # GeoJSON for the map: join to the parcels of the feature run
    pg = Path(_features_file(fj)).parent / "parcels_with_features.geojson"
    gj = job.dir / "parcels_predicted.geojson"
    if pg.exists():
        fc = json.load(open(pg))
        idx = {pid: k for k, pid in enumerate(out["parcel_id"])}
        for f in fc["features"]:
            k = idx.get(str(f["properties"].get("parcel_id")))
            if k is None:
                continue
            for c in cols:
                if c == "parcel_id" or c.endswith("_model"):
                    continue
                v = out[c][k]
                f["properties"][c] = (None if not np.isfinite(v) else round(float(v), 4)) if isinstance(v, (float, np.floating)) else v
        json.dump(fc, open(gj, "w"), separators=(",", ":"))
        _output(job, gj, "map", "Parcels with estimates (GeoJSON)")
    tasks = [t for t, _, _ in models]
    dist = {t: dict(Counter([x for x in out[t] if x])) for t in tasks}
    conf = {t: float(np.nanmean(out[f"{t}_confidence"])) for t in tasks}
    job.summary.update({"parcels": n, "tasks": tasks, "distribution": dist, "mean_confidence": conf, "features_job_id": fj["id"],
                        "models": {t: m["id"] for t, m, _ in models},
                        "not_assessable": int((vf < min_valid).sum())})
    _output(job, path, "predictions", f"Estimates for {n} parcels ({', '.join(tasks)})")
    job.stage_done("Predictions written")


# =================================================================================================== verification
VER_STAGES = [("validation", "Validate inputs"), ("map", "Map DCS crops to model classes"), ("compare", "Compare estimates with declarations"),
              ("cases", "Create evidence-backed cases")]
VER_W = {"validation": 10, "map": 10, "compare": 50, "cases": 30}
MIXED = ("+", " and ", "mixed", "intercrop", "inter-crop")


def _norm(s: str) -> str:
    return " ".join(str(s or "").lower().replace("(", " ").replace(")", " ").replace("/", " ").split())


def auto_crop_mapping(dcs_values: list[str], classes: list[str]) -> dict:
    out = {}
    nc = {_norm(c): c for c in classes}
    for v in sorted(set(x for x in dcs_values if x)):
        nv = _norm(v)
        if nv in nc:
            out[v] = nc[nv]; continue
        hit = [c for k, c in nc.items() if nv and (nv in k or k in nv) and not any(m in nv for m in MIXED)]
        if len(hit) == 1:
            out[v] = hit[0]
    return out


def run_verify(job) -> None:
    cfg = job.config
    job.stage("validation")
    pj = db.one("SELECT * FROM processing_jobs WHERE id=:id AND project_id=:p AND kind='predict' AND status='succeeded'", {"id": cfg["predict_job_id"], "p": job.project_id})
    if not pj:
        raise ValueError("Run predictions with an approved model first.")
    pout = next(o for o in loads(pj["outputs"], []) if o["role"] == "predictions")
    _, prows = ML.read_features(pout["path"])
    pred = {r["parcel_id"]: r for r in prows}
    dcs = _ds(job, cfg["dcs_dataset_id"])
    from ..geo.tables import read_table
    dh, drows = read_table(dcs["storage_path"], dcs["ext"])
    def find(*names):
        return next((h for h in dh if h.lower() in names), None)
    c_pid = find("parcel_id", "parcelid", "parcel"); c_crop = find("declared_crop", "crop", "crop_name")
    c_sown = find("declared_sown", "sown", "sown_status"); c_area = find("declared_area_ha", "area_ha", "area")
    c_id = find("dcs_id", "record_id", "id")
    if not c_pid or not c_crop:
        raise ValueError(f"{dcs['name']} needs parcel_id and declared_crop columns (found: {', '.join(dh[:15])}).")
    feats_job = db.one("SELECT * FROM processing_jobs WHERE id=:id", {"id": loads(pj["summary"], {}).get("features_job_id")})
    _, frows = ML.read_features(_features_file(feats_job))
    feat = {r["parcel_id"]: r for r in frows}
    synthetic = bool(loads(dcs["meta"], {}).get("synthetic"))
    if synthetic:
        job.warn(f"{dcs['name']} is SYNTHETIC test data: the resulting cases are for testing the workflow only.")
    job.stage_done(f"{len(drows)} DCS rows · {len(pred)} parcel estimates")

    job.stage("map")
    model_id = loads(pj["summary"], {}).get("models", {}).get("crop_type")
    m = db.one("SELECT * FROM project_models WHERE id=:id", {"id": model_id}) if model_id else None
    classes = loads(m["classes"], []) if m else []
    proj = db.one("SELECT * FROM projects WHERE id=:id", {"id": job.project_id})
    settings = loads(proj["settings"], {})
    mapping = {**auto_crop_mapping([r.get(c_crop) for r in drows], classes), **(settings.get("crop_mapping") or {}), **(cfg.get("crop_mapping") or {})}
    th = {**(settings.get("thresholds") or {}), **(cfg.get("thresholds") or {})}
    min_conf = float(th.get("min_confidence", 0.6)); min_valid = float(th.get("min_valid_fraction", 0.6))
    tol = float(th.get("area_tolerance", 0.25)); min_area = float(th.get("min_area_ha", 0.2))
    unm = sorted(set(str(r.get(c_crop)) for r in drows if r.get(c_crop) and str(r.get(c_crop)) not in mapping))
    job.log("Crop mapping: " + "; ".join(f"{k} → {v}" for k, v in mapping.items()))
    if unm:
        job.log("Not mapped (treated as Inconclusive): " + ", ".join(unm))
    job.stage_done(f"{len(mapping)} DCS crop name(s) mapped")

    job.stage("compare")
    run_id = new_id("vrn")
    db.insert("project_verification_runs", {"id": run_id, "project_id": job.project_id, "job_id": job.id, "model_ids": dumps(loads(pj["summary"], {}).get("models", {})),
                                             "datasets": dumps({"dcs": dcs["id"], "predict_job": pj["id"], "synthetic": synthetic}),
                                             "thresholds": dumps(th), "summary": "{}", "created_by": job.row["created_by"], "created_at": now_iso()})
    cases = []
    t = now_iso()
    for k, r in enumerate(drows):
        pid = str(r.get(c_pid) or "")
        decl = str(r.get(c_crop) or "").strip()
        sown_d = str(r.get(c_sown) or "").strip().upper()[:1] if c_sown else ""
        p = pred.get(pid); f = feat.get(pid)
        reasons = []; outcome = "match"; conf = None
        ev = {"declared_crop": decl or None, "declared_sown": sown_d or None, "dcs_id": r.get(c_id) if c_id else None,
              "season": r.get("season"), "village": r.get("village"), "survey_no": r.get("survey_no")}
        if p is None or f is None:
            outcome = "not_assessable"; reasons.append("Parcel is outside the analysed area or has no estimate.")
        else:
            vf = ML._num(f.get("valid_fraction")); area = ML._num(f.get("area_ha"))
            est = p.get("crop_type") or ""; conf = ML._num(p.get("crop_type_confidence"))
            ev.update({"estimated_crop": est or None, "confidence": None if not np.isfinite(conf) else round(conf, 3),
                       "margin": round(ML._num(p.get("crop_type_margin")), 3) if np.isfinite(ML._num(p.get("crop_type_margin"))) else None,
                       "valid_fraction": round(vf, 3) if np.isfinite(vf) else None, "parcel_area_ha": round(area, 3) if np.isfinite(area) else None,
                       "ndvi": ML._num(f.get("NDVI_mean")), "ndmi": ML._num(f.get("NDMI_mean")), "vh_db": ML._num(f.get("S1_VH_dB_mean")),
                       "vigour": p.get("vigour"), "water_stress": p.get("water_stress_ndmi"),
                       "model": p.get("crop_type_model"), "model_id": model_id})
            ev = {k2: (None if isinstance(v, float) and not np.isfinite(v) else (round(v, 4) if isinstance(v, float) else v)) for k2, v in ev.items()}
            if not np.isfinite(vf) or vf < min_valid:
                outcome = "not_assessable"; reasons.append(f"Only {vf:.0%} of the parcel has valid pixels (minimum {min_valid:.0%}).")
            elif np.isfinite(area) and area < min_area:
                outcome = "not_assessable"; reasons.append(f"Parcel is {area:.2f} ha, below the {min_area} ha minimum for 10 m imagery.")
            elif not est:
                outcome = "not_assessable"; reasons.append("No crop estimate for this parcel.")
            else:
                if decl and any(mx in decl.lower() for mx in MIXED):
                    outcome = "inconclusive"; reasons.append("Mixed or intercropping declared; single-crop estimates cannot confirm it.")
                elif decl and decl not in mapping:
                    outcome = "inconclusive"; reasons.append(f"Declared crop “{decl}” has no mapping to a model class.")
                elif np.isfinite(conf) and conf < min_conf:
                    outcome = "inconclusive"; reasons.append(f"Model confidence {conf:.2f} is below the {min_conf:.2f} threshold.")
                else:
                    declared_class = mapping.get(decl) if decl else None
                    not_sown_est = "fallow" in est.lower() or "not sown" in est.lower()
                    if not decl or sown_d == "N":
                        if not not_sown_est:
                            outcome = "discrepancy"; reasons.append(f"No crop declared, but the estimate is {est}.")
                    elif declared_class != est:
                        outcome = "discrepancy"
                        if not_sown_est:
                            reasons.append(f"Declared {decl}, but the parcel appears not sown ({est}).")
                        else:
                            reasons.append(f"Declared {decl}; estimated {est}.")
                if outcome in ("match", "discrepancy") and c_area and np.isfinite(area):
                    da = ML._num(r.get(c_area))
                    if np.isfinite(da) and area > 0 and abs(da - area) / area > tol:
                        outcome = "discrepancy" if outcome == "match" else outcome
                        reasons.append(f"Declared area {da:.2f} ha differs from the parcel area {area:.2f} ha by {abs(da - area) / area:.0%} (tolerance {tol:.0%}).")
        if synthetic:
            ev["synthetic_source"] = True
        sev = {"discrepancy": 1.0, "inconclusive": 0.5, "not_assessable": 0.2, "match": 0.0}[outcome]
        area_v = ev.get("parcel_area_ha") or 0
        prio = round(sev * (conf if conf is not None and np.isfinite(conf) else 0.5) * (1 + min(area_v, 10) / 10), 4)
        cases.append({"id": new_id("cas"), "project_id": job.project_id, "run_id": run_id, "parcel_id": pid, "dcs_id": ev.get("dcs_id"),
                      "outcome": outcome, "reasons": dumps(reasons), "evidence": dumps(G._jsonable(ev)),
                      "confidence": None if conf is None or not np.isfinite(conf) else float(conf), "priority": prio, "status": "open",
                      "updated_at": t})
        if k % 200 == 0:
            job.stage_progress(k / max(1, len(drows)))
    job.stage_done(f"{len(cases)} declarations compared")

    job.stage("cases")
    db.insert_many("project_cases", cases)
    cnt = Counter(c["outcome"] for c in cases)
    reasons_all = Counter()
    for c in cases:
        for r_ in loads(c["reasons"], []):
            reasons_all[r_.split(";")[0].split(",")[0][:40]] += 1
    summary = {"total": len(cases), "outcomes": dict(cnt), "mapping": mapping, "unmapped": unm, "thresholds": th, "synthetic": synthetic,
               "predict_job_id": pj["id"], "dcs_dataset_id": dcs["id"]}
    db.execute("UPDATE project_verification_runs SET summary=:s WHERE id=:id", {"s": dumps(G._jsonable(summary)), "id": run_id})
    job.summary.update({"run_id": run_id, **summary})
    path = job.dir / "verification_cases.csv"
    job.dir.mkdir(parents=True, exist_ok=True)
    with open(path, "w", newline="", encoding="utf-8") as f:
        wr = csv.writer(f)
        wr.writerow(["parcel_id", "dcs_id", "outcome", "declared_crop", "estimated_crop", "confidence", "reasons"])
        for c in cases:
            e = loads(c["evidence"], {})
            wr.writerow([c["parcel_id"], c["dcs_id"], c["outcome"], e.get("declared_crop"), e.get("estimated_crop"), e.get("confidence"), " | ".join(loads(c["reasons"], []))])
    _output(job, path, "cases", f"Verification outcomes ({len(cases)} declarations)")
    job.stage_done(", ".join(f"{v} {k.replace('_', ' ')}" for k, v in cnt.most_common()))


G.register_pipeline("stack", STACK_STAGES, STACK_W, run_stack)
G.register_pipeline("parcel_features", FEAT_STAGES, FEAT_W, run_parcel_features)
G.register_pipeline("train", TRAIN_STAGES, TRAIN_W, run_train)
G.register_pipeline("predict", PRED_STAGES, PRED_W, run_predict)
G.register_pipeline("verify", VER_STAGES, VER_W, run_verify)
