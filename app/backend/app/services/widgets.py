"""Widget registry: every widget type declares its category, permission, default size and data query.

Data queries are always scoped to the caller's geographical jurisdiction and the selected filters.
Results carry `demo: true` when they are computed from demonstration data.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from typing import Callable

from ..db import db, loads
from ..rbac import Principal, scope_clause

OPEN_CASE = ("generated", "pending_approval", "assigned", "in_field", "submitted")
CLOSED_CASE = ("closed_confirmed", "closed_discrepancy", "closed_inconclusive")
OUTCOMES = ["consistent", "potential_discrepancy", "inconclusive", "insufficient_evidence", "not_assessable"]


@dataclass
class Filters:
    season: str
    district: str | None = None
    taluka: str | None = None
    village: str | None = None


@dataclass
class WidgetType:
    type: str
    title: str
    category: str
    description: str
    perm: str
    w: int
    h: int
    min_w: int
    min_h: int
    fn: Callable
    config: dict           # JSON-schema-like config description used by the UI
    duplicable: bool = True


REGISTRY: dict[str, WidgetType] = {}


def widget(type_, title, category, description, perm="dashboard.view", w=3, h=2, min_w=2, min_h=2, config=None, duplicable=True):
    def deco(fn):
        REGISTRY[type_] = WidgetType(type_, title, category, description, perm, w, h, min_w, min_h, fn, config or {}, duplicable)
        return fn
    return deco


# ------------------------------------------------------------------ query helpers
def geo_where(p: Principal, f: Filters, params: dict, alias_v="v", alias_t="t") -> str:
    parts = [scope_clause(p, f"{alias_v}.code", params)]
    if f.village:
        parts.append(f"{alias_v}.code=:f_village"); params["f_village"] = f.village
    elif f.taluka:
        parts.append(f"{alias_v}.taluka_code=:f_taluka"); params["f_taluka"] = f.taluka
    elif f.district:
        parts.append(f"{alias_t}.district_code=:f_district"); params["f_district"] = f.district
    return " AND ".join(parts)


GEO_JOIN = "JOIN villages v ON v.code=pa.village_code JOIN talukas t ON t.code=v.taluka_code"


def _prev_season(season: str) -> str | None:
    s = db.one("SELECT * FROM seasons WHERE code=:c", {"c": season})
    if not s:
        return None
    r = db.one("SELECT code FROM seasons WHERE kind=:k AND start_date<:d ORDER BY start_date DESC LIMIT 1", {"k": s["kind"], "d": s["start_date"]})
    return r["code"] if r else None


def _count_outcome(p, f, outcome, season=None) -> int:
    params = {"s": season or f.season, "o": outcome}
    w = geo_where(p, f, params)
    return db.scalar(f"SELECT COUNT(*) AS n FROM crop_predictions cp JOIN parcels pa ON pa.id=cp.parcel_id {GEO_JOIN} WHERE cp.season_code=:s AND cp.outcome=:o AND {w}", params) or 0


def kpi(value, label, *, link=None, prev=None, unit=None, fmt="int", note=None, demo=True, breakdown=None):
    out = {"kind": "kpi", "value": value, "label": label, "link": link, "unit": unit, "format": fmt, "demo": demo}
    if prev is not None and prev != 0 and value is not None:
        out["delta_pct"] = round((value - prev) / prev * 100, 1)
        out["previous"] = prev
    if note:
        out["note"] = note
    if breakdown is not None:
        out["breakdown"] = breakdown
    return out


def _by_district(p, f, sql_tail: str, params: dict) -> list:
    w = geo_where(p, f, params)
    rows = db.all(f"SELECT d.name AS name, COUNT(*) AS n FROM parcels pa {GEO_JOIN} JOIN districts d ON d.code=t.district_code {sql_tail} AND {w} GROUP BY d.name ORDER BY d.name", params)
    return rows


# ------------------------------------------------------------------ OVERVIEW KPIs
@widget("kpi_total_parcels", "Total Parcels", "Overview", "Parcels within your jurisdiction and filters.", "geo.view", 2, 2)
def w_total_parcels(p, f, cfg):
    params = {}
    w = geo_where(p, f, params)
    n = db.scalar(f"SELECT COUNT(*) AS n FROM parcels pa {GEO_JOIN} WHERE {w}", params)
    area = db.scalar(f"SELECT COALESCE(SUM(pa.area_ha),0) AS a FROM parcels pa {GEO_JOIN} WHERE {w}", params)
    return kpi(n, "parcels", link="/geo/parcels", note=f"{area:,.0f} ha total")


@widget("kpi_dcs_surveys", "Total DCS Surveys", "Overview", "Digital Crop Survey declarations for the season.", "cases.view", 2, 2)
def w_dcs(p, f, cfg):
    def count(season):
        params = {"s": season}
        w = geo_where(p, f, params)
        return db.scalar(f"SELECT COUNT(*) AS n FROM dcs_records r JOIN parcels pa ON pa.id=r.parcel_id {GEO_JOIN} WHERE r.season_code=:s AND {w}", params) or 0
    prev = _prev_season(f.season)
    return kpi(count(f.season), "declarations", link="/geo/parcels?has_dcs=1", prev=count(prev) if prev else None)


@widget("kpi_survey_coverage", "Survey Coverage", "Overview", "Share of parcels with a DCS declaration this season.", "cases.view", 2, 2)
def w_cov(p, f, cfg):
    params = {"s": f.season}
    w = geo_where(p, f, params)
    tot = db.scalar(f"SELECT COUNT(*) AS n FROM parcels pa {GEO_JOIN} WHERE {w}", params) or 0
    cov = db.scalar(f"SELECT COUNT(DISTINCT r.parcel_id) AS n FROM dcs_records r JOIN parcels pa ON pa.id=r.parcel_id {GEO_JOIN} WHERE r.season_code=:s AND {w}", params) or 0
    return kpi(round(cov / tot * 100, 1) if tot else None, "of parcels surveyed", unit="%", fmt="pct", link="/geo/parcels?has_dcs=0",
               note=f"{tot - cov:,} parcels without a declaration")


def _case_count(p, f, statuses, season=None):
    params = {"s": season or f.season}
    w = geo_where(p, f, params)
    ph = ",".join(f":st{i}" for i in range(len(statuses)))
    params.update({f"st{i}": s for i, s in enumerate(statuses)})
    return db.scalar(f"SELECT COUNT(*) AS n FROM verification_cases c JOIN parcels pa ON pa.id=c.parcel_id {GEO_JOIN} WHERE c.season_code=:s AND c.status IN ({ph}) AND {w}", params) or 0


@widget("kpi_verified", "Verified Parcels", "Overview", "Cases closed with an officer decision this season.", "cases.view", 2, 2)
def w_verified(p, f, cfg):
    prev = _prev_season(f.season)
    return kpi(_case_count(p, f, CLOSED_CASE), "closed by officers", link="/verification/cases?status=closed",
               prev=_case_count(p, f, CLOSED_CASE, prev) if prev else None)


@widget("kpi_pending", "Pending Verification", "Overview", "Open cases awaiting approval, field visit or decision.", "cases.view", 2, 2)
def w_pending(p, f, cfg):
    return kpi(_case_count(p, f, OPEN_CASE), "open cases", link="/verification/cases?status=open",
               breakdown=[{"name": s.replace("_", " "), "n": _case_count(p, f, (s,))} for s in OPEN_CASE])


@widget("kpi_discrepancies", "Potential Discrepancies", "Overview", "Model and DCS disagree with adequate confidence — a reason to look, not a finding.", "cases.view", 2, 2)
def w_disc(p, f, cfg):
    prev = _prev_season(f.season)
    return kpi(_count_outcome(p, f, "potential_discrepancy"), "parcels flagged", link="/geo/parcels?outcome=potential_discrepancy",
               prev=_count_outcome(p, f, "potential_discrepancy", prev) if prev else None)


@widget("kpi_not_assessable", "Not Assessable", "Overview", "Parcels too small, without valid boundaries, or outside model scope.", "geo.view", 2, 2)
def w_na(p, f, cfg):
    return kpi(_count_outcome(p, f, "not_assessable"), "parcels", link="/geo/parcels?outcome=not_assessable")


@widget("kpi_inconclusive", "Inconclusive Parcels", "Overview", "Evidence does not clearly support or contradict the declaration.", "geo.view", 2, 2)
def w_inc(p, f, cfg):
    return kpi(_count_outcome(p, f, "inconclusive"), "parcels", link="/geo/parcels?outcome=inconclusive")


# ------------------------------------------------------------------ GEOGRAPHY
@widget("geo_mini_map", "Mini GIS Map", "Geography", "Village-level overview of parcels and potential discrepancies.", "geo.view", 7, 6, 4, 4,
        config={"metric": {"type": "select", "label": "Colour villages by", "options": ["discrepancy_rate", "coverage", "parcels"], "default": "discrepancy_rate"}})
def w_map(p, f, cfg):
    params = {"s": f.season}
    w = geo_where(p, f, params)
    rows = db.all(f"""SELECT v.code, v.name, v.lat, v.lon, t.name AS taluka, t.district_code AS district,
        COUNT(pa.id) AS parcels,
        SUM(CASE WHEN cp.outcome='potential_discrepancy' THEN 1 ELSE 0 END) AS discrepancies,
        SUM(CASE WHEN cp.outcome IS NOT NULL AND cp.outcome<>'not_assessable' THEN 1 ELSE 0 END) AS assessed,
        SUM(CASE WHEN r.id IS NOT NULL THEN 1 ELSE 0 END) AS surveyed
        FROM parcels pa {GEO_JOIN}
        LEFT JOIN crop_predictions cp ON cp.parcel_id=pa.id AND cp.season_code=:s
        LEFT JOIN dcs_records r ON r.parcel_id=pa.id AND r.season_code=:s
        WHERE {w} GROUP BY v.code, v.name, v.lat, v.lon, t.name, t.district_code""", params)
    talukas = db.all("SELECT code, name, lat, lon FROM talukas")
    keep = {r["code"].rsplit("-V", 1)[0] for r in rows}
    return {"kind": "map", "villages": rows, "talukas": [t for t in talukas if t["code"] in keep], "metric": cfg.get("metric", "discrepancy_rate"),
            "link": "/geo/command-centre", "demo": True}


@widget("geo_district_coverage", "District Coverage", "Geography", "Parcels, survey coverage and assessment by district.", "geo.view", 4, 3)
def w_dcov(p, f, cfg):
    params = {"s": f.season}
    w = geo_where(p, f, params)
    rows = db.all(f"""SELECT d.code, d.name, COUNT(pa.id) AS parcels,
        SUM(CASE WHEN r.id IS NOT NULL THEN 1 ELSE 0 END) AS surveyed,
        SUM(CASE WHEN cp.outcome IS NOT NULL AND cp.outcome<>'not_assessable' THEN 1 ELSE 0 END) AS assessed
        FROM parcels pa {GEO_JOIN} JOIN districts d ON d.code=t.district_code
        LEFT JOIN dcs_records r ON r.parcel_id=pa.id AND r.season_code=:s
        LEFT JOIN crop_predictions cp ON cp.parcel_id=pa.id AND cp.season_code=:s
        WHERE {w} GROUP BY d.code, d.name ORDER BY d.name""", params)
    return {"kind": "bars", "rows": [{"key": r["code"], "label": r["name"], "values": {"Surveyed": r["surveyed"], "Assessed": r["assessed"]},
                                      "total": r["parcels"], "link": f"/geo/parcels?district={r['code']}"} for r in rows], "unit": "parcels", "demo": True}


@widget("geo_village_coverage", "Village Coverage", "Geography", "Villages with the lowest survey coverage first.", "geo.view", 4, 4,
        config={"limit": {"type": "number", "label": "Villages shown", "min": 3, "max": 25, "default": 8}})
def w_vcov(p, f, cfg):
    params = {"s": f.season}
    w = geo_where(p, f, params)
    rows = db.all(f"""SELECT v.code, v.name, t.name AS taluka, COUNT(pa.id) AS parcels, SUM(CASE WHEN r.id IS NOT NULL THEN 1 ELSE 0 END) AS surveyed
        FROM parcels pa {GEO_JOIN} LEFT JOIN dcs_records r ON r.parcel_id=pa.id AND r.season_code=:s WHERE {w}
        GROUP BY v.code, v.name, t.name""", params)
    for r in rows:
        r["coverage"] = round(r["surveyed"] / r["parcels"] * 100, 1) if r["parcels"] else 0
        r["link"] = f"/geo/parcels?village={r['code']}"
    rows.sort(key=lambda r: r["coverage"])
    return {"kind": "table", "columns": [("name", "Village"), ("taluka", "Taluka"), ("parcels", "Parcels"), ("coverage", "Coverage %")],
            "rows": rows[: int(cfg.get("limit", 8))], "demo": True}


@widget("geo_parcel_distribution", "Parcel Distribution", "Geography", "Parcel size distribution (hectares).", "geo.view", 4, 3)
def w_pdist(p, f, cfg):
    params = {}
    w = geo_where(p, f, params)
    areas = [r["a"] for r in db.all(f"SELECT pa.area_ha AS a FROM parcels pa {GEO_JOIN} WHERE {w}", params)]
    edges = [0, 0.25, 0.5, 1, 1.5, 2, 3, 5, 1e9]
    labels = ["<0.25", "0.25–0.5", "0.5–1", "1–1.5", "1.5–2", "2–3", "3–5", "5+"]
    counts = [0] * len(labels)
    for a in areas:
        for i in range(len(labels)):
            if edges[i] <= a < edges[i + 1]:
                counts[i] += 1
                break
    return {"kind": "histogram", "bins": [{"label": l, "n": c} for l, c in zip(labels, counts)], "unit": "parcels",
            "note": "Parcels under 0.25 ha are not assessable with 10 m Sentinel pixels.", "demo": True}


@widget("geo_discrepancy_heatmap", "Discrepancy Heatmap", "Geography", "Outcome rates by taluka.", "cases.view", 6, 4, 4, 3)
def w_heat(p, f, cfg):
    params = {"s": f.season}
    w = geo_where(p, f, params)
    rows = db.all(f"""SELECT t.code, t.name, cp.outcome, COUNT(*) AS n FROM crop_predictions cp JOIN parcels pa ON pa.id=cp.parcel_id {GEO_JOIN}
        WHERE cp.season_code=:s AND {w} GROUP BY t.code, t.name, cp.outcome""", params)
    by = defaultdict(lambda: defaultdict(int))
    names = {}
    for r in rows:
        by[r["code"]][r["outcome"]] += r["n"]
        names[r["code"]] = r["name"]
    out = []
    for code, d in sorted(by.items(), key=lambda kv: names[kv[0]]):
        tot = sum(d.values())
        out.append({"key": code, "label": names[code], "cells": {o: round(d[o] / tot * 100, 1) if tot else 0 for o in OUTCOMES}, "total": tot,
                    "link": f"/geo/parcels?taluka={code}"})
    return {"kind": "heatmap", "rows": out, "columns": OUTCOMES, "unit": "% of parcels", "demo": True}


# ------------------------------------------------------------------ CROP INTELLIGENCE
def _crop_meta():
    return {r["code"]: r for r in db.all("SELECT code, name, color FROM crops")}


@widget("crop_distribution", "Crop Distribution", "Crop Intelligence", "Declared (DCS) vs model-estimated crop counts.", "crops.view", 5, 3, 3, 3,
        config={"view": {"type": "select", "label": "Show", "options": ["both", "declared", "estimated"], "default": "both"}})
def w_cropdist(p, f, cfg):
    params = {"s": f.season}
    w = geo_where(p, f, params)
    dec = {r["c"]: r["n"] for r in db.all(f"SELECT r.declared_crop AS c, COUNT(*) AS n FROM dcs_records r JOIN parcels pa ON pa.id=r.parcel_id {GEO_JOIN} WHERE r.season_code=:s AND {w} GROUP BY r.declared_crop", params)}
    est = {r["c"]: r["n"] for r in db.all(f"SELECT cp.predicted_crop AS c, COUNT(*) AS n FROM crop_predictions cp JOIN parcels pa ON pa.id=cp.parcel_id {GEO_JOIN} WHERE cp.season_code=:s AND cp.predicted_crop IS NOT NULL AND {w} GROUP BY cp.predicted_crop", params)}
    meta = _crop_meta()
    keys = [k for k in meta if k in dec or k in est]
    return {"kind": "crop_compare", "rows": [{"key": k, "label": meta[k]["name"], "color": meta[k]["color"], "declared": dec.get(k, 0), "estimated": est.get(k, 0)} for k in keys],
            "view": cfg.get("view", "both"), "note": "Model not yet validated — treat estimates as indicative.", "demo": True}


@widget("crop_area", "Crop-wise Area", "Crop Intelligence", "Declared area by crop (ha).", "crops.view", 4, 3)
def w_croparea(p, f, cfg):
    params = {"s": f.season}
    w = geo_where(p, f, params)
    rows = db.all(f"SELECT r.declared_crop AS c, SUM(COALESCE(r.declared_area_ha, pa.area_ha)) AS ha FROM dcs_records r JOIN parcels pa ON pa.id=r.parcel_id {GEO_JOIN} WHERE r.season_code=:s AND {w} GROUP BY r.declared_crop ORDER BY ha DESC", params)
    meta = _crop_meta()
    return {"kind": "donut", "slices": [{"key": r["c"], "label": meta[r["c"]]["name"], "color": meta[r["c"]]["color"], "value": round(r["ha"], 1)} for r in rows if r["c"]],
            "unit": "ha", "demo": True}


@widget("crop_confidence_distribution", "Confidence Distribution", "Crop Intelligence", "Distribution of model confidence. Confidence is not accuracy.", "crops.view", 6, 3, 3, 3)
def w_confdist(p, f, cfg):
    params = {"s": f.season}
    w = geo_where(p, f, params)
    vals = [r["c"] for r in db.all(f"SELECT cp.confidence AS c FROM crop_predictions cp JOIN parcels pa ON pa.id=cp.parcel_id {GEO_JOIN} WHERE cp.season_code=:s AND cp.confidence IS NOT NULL AND {w}", params)]
    bins = [0] * 10
    for v in vals:
        bins[min(9, int(v * 10))] += 1
    return {"kind": "histogram", "bins": [{"label": f"{i * 10}–{i * 10 + 10}%", "n": n} for i, n in enumerate(bins)], "unit": "predictions",
            "note": "Model confidence describes one prediction. Accuracy must be measured on independent ground truth — not yet available.", "demo": True}


@widget("crop_growth_trends", "Crop Growth Trends", "Crop Intelligence", "Seasonal vegetation and radar profiles by crop.", "crops.view", 6, 3, 3, 3)
def w_growth(p, f, cfg):
    n = db.scalar("SELECT COUNT(*) AS n FROM parcel_observations") or 0
    if not n:
        return {"kind": "empty", "reason": "No parcel time series has been ingested yet.",
                "action": "Connect Sentinel-1/2 in Data Sources. Feature extraction arrives with the Phase 3 processing pipeline.",
                "link": "/admin/data-sources"}
    return {"kind": "empty", "reason": "Time-series aggregation is not implemented in this build."}


@widget("crop_seasonal_comparison", "Seasonal Comparison", "Crop Intelligence", "Outcome mix across seasons.", "crops.view", 5, 3, 3, 3)
def w_seasonal(p, f, cfg):
    params = {}
    w = geo_where(p, f, params)
    rows = db.all(f"SELECT cp.season_code AS s, cp.outcome AS o, COUNT(*) AS n FROM crop_predictions cp JOIN parcels pa ON pa.id=cp.parcel_id {GEO_JOIN} WHERE {w} GROUP BY cp.season_code, cp.outcome", params)
    seasons = {r["code"]: r["name"] for r in db.all("SELECT code, name FROM seasons ORDER BY start_date")}
    by = defaultdict(dict)
    for r in rows:
        by[r["s"]][r["o"]] = r["n"]
    return {"kind": "stacked", "rows": [{"key": s, "label": seasons[s], "values": {o: by[s].get(o, 0) for o in OUTCOMES}} for s in seasons if s in by],
            "series": OUTCOMES, "demo": True}


# ------------------------------------------------------------------ SATELLITE
def _scene_scope(p, f, params):
    ds = p.district_scope()
    parts = []
    if f.district:
        parts.append("s.district_code=:fd"); params["fd"] = f.district
    elif f.taluka or f.village:
        code = (f.taluka or f.village)[:6]
        parts.append("s.district_code=:fd"); params["fd"] = code
    if ds is not None:
        parts.append("s.district_code IN (" + ",".join(f":ds{i}" for i in range(len(ds))) + ")" if ds else "1=0")
        params.update({f"ds{i}": d for i, d in enumerate(ds)})
    return " AND ".join(parts) or "1=1"


def _season_window(season):
    s = db.one("SELECT start_date, end_date FROM seasons WHERE code=:c", {"c": season})
    return (s["start_date"], s["end_date"] + "T23:59:59") if s else ("1900-01-01", "2999-12-31")


@widget("sat_latest", "Latest Satellite Acquisition", "Satellite", "Most recent Sentinel-1 and Sentinel-2 catalogue entries.", "geo.view", 4, 3)
def w_latest(p, f, cfg):
    params = {}
    w = _scene_scope(p, f, params)
    out = []
    for plat in ("sentinel-1", "sentinel-2"):
        params["pl"] = plat
        r = db.one(f"SELECT s.*, d.name AS district FROM satellite_scenes s LEFT JOIN districts d ON d.code=s.district_code WHERE s.platform=:pl AND {w} ORDER BY s.acquired_at DESC LIMIT 1", params)
        if r:
            out.append(r)
    st = db.one("SELECT status FROM data_sources WHERE id='ds_s1'")
    return {"kind": "scenes", "items": out, "integration_status": st["status"] if st else "not_configured", "demo": True,
            "note": "Catalogue entries come from the sample dataset; no live Copernicus connection is configured." if (st and st["status"] != "connected") else None}


def _scene_months(p, f, platform):
    params = {"pl": platform}
    a, b = _season_window(f.season)
    params.update({"a": a, "b": b})
    w = _scene_scope(p, f, params)
    rows = db.all(f"SELECT substr(s.acquired_at,1,7) AS m, COUNT(*) AS n, AVG(s.cloud_pct) AS cloud, SUM(CASE WHEN s.status='failed' THEN 1 ELSE 0 END) AS failed FROM satellite_scenes s WHERE s.platform=:pl AND s.acquired_at BETWEEN :a AND :b AND {w} GROUP BY substr(s.acquired_at,1,7) ORDER BY m", params)
    return rows


@widget("sat_s1_coverage", "Sentinel-1 Coverage", "Satellite", "Radar acquisitions per month — unaffected by cloud.", "geo.view", 4, 3)
def w_s1(p, f, cfg):
    rows = _scene_months(p, f, "sentinel-1")
    return {"kind": "bars_simple", "rows": [{"label": r["m"], "n": r["n"], "flag": r["failed"]} for r in rows], "unit": "scenes", "demo": True}


@widget("sat_s2_coverage", "Sentinel-2 Coverage", "Satellite", "Optical acquisitions and mean cloud cover per month.", "geo.view", 4, 3)
def w_s2(p, f, cfg):
    rows = _scene_months(p, f, "sentinel-2")
    return {"kind": "bars_line", "rows": [{"label": r["m"], "n": r["n"], "line": round(r["cloud"] or 0, 1)} for r in rows], "unit": "scenes",
            "line_label": "Mean cloud %", "demo": True}


@widget("sat_observation_timeline", "Observation Timeline", "Satellite", "Acquisitions across the season; optical marks show cloud cover.", "geo.view", 5, 4, 4, 3)
def w_timeline(p, f, cfg):
    params = {}
    a, b = _season_window(f.season)
    params.update({"a": a, "b": b})
    w = _scene_scope(p, f, params)
    rows = db.all(f"SELECT s.platform, s.acquired_at, s.cloud_pct, s.status, s.district_code FROM satellite_scenes s WHERE s.acquired_at BETWEEN :a AND :b AND {w} ORDER BY s.acquired_at", params)
    return {"kind": "timeline", "start": a, "end": b[:10], "items": rows, "demo": True}


@widget("sat_data_quality", "Data Quality", "Satellite", "Evidence sufficiency and processing health.", "geo.view", 4, 3)
def w_dq(p, f, cfg):
    params = {"s": f.season}
    w = geo_where(p, f, params)
    r = db.one(f"""SELECT AVG(cp.quality_factor) AS q, SUM(CASE WHEN cp.outcome='insufficient_evidence' THEN 1 ELSE 0 END) AS ins, COUNT(*) AS n
        FROM crop_predictions cp JOIN parcels pa ON pa.id=cp.parcel_id {GEO_JOIN} WHERE cp.season_code=:s AND {w}""", params)
    p2 = {}
    a, b = _season_window(f.season)
    p2.update({"a": a, "b": b})
    ws = _scene_scope(p, f, p2)
    sc = db.one(f"SELECT COUNT(*) AS n, SUM(CASE WHEN s.status='failed' THEN 1 ELSE 0 END) AS failed, SUM(CASE WHEN s.platform='sentinel-2' AND s.cloud_pct>=60 THEN 1 ELSE 0 END) AS cloudy, SUM(CASE WHEN s.platform='sentinel-2' THEN 1 ELSE 0 END) AS s2 FROM satellite_scenes s WHERE s.acquired_at BETWEEN :a AND :b AND {ws}", p2)
    return {"kind": "stats", "items": [
        {"label": "Mean quality factor", "value": round(r["q"] or 0, 2), "format": "num"},
        {"label": "Insufficient evidence", "value": round((r["ins"] or 0) / r["n"] * 100, 1) if r["n"] else 0, "format": "pct"},
        {"label": "Failed scenes", "value": sc["failed"] or 0, "format": "int"},
        {"label": "Optical scenes ≥60% cloud", "value": round((sc["cloudy"] or 0) / sc["s2"] * 100, 1) if sc["s2"] else 0, "format": "pct"}], "demo": True}


# ------------------------------------------------------------------ OPERATIONS
def _cases(p, f, statuses, limit, order="c.risk_score DESC"):
    params = {"s": f.season}
    w = geo_where(p, f, params)
    ph = ",".join(f":st{i}" for i in range(len(statuses)))
    params.update({f"st{i}": s for i, s in enumerate(statuses)})
    params["lim"] = limit
    return db.all(f"""SELECT c.id, c.case_ref, c.priority, c.status, c.risk_score, c.created_at, c.updated_at, pa.parcel_code, v.name AS village, t.name AS taluka,
        r.declared_crop, cp.predicted_crop, cp.confidence, u.full_name AS assignee
        FROM verification_cases c JOIN parcels pa ON pa.id=c.parcel_id {GEO_JOIN}
        LEFT JOIN dcs_records r ON r.id=c.dcs_record_id LEFT JOIN crop_predictions cp ON cp.id=c.prediction_id LEFT JOIN users u ON u.id=c.assigned_to
        WHERE c.season_code=:s AND c.status IN ({ph}) AND {w} ORDER BY {order} LIMIT :lim""", params)


@widget("ops_pending_cases", "Pending Cases", "Operations", "Highest-priority open cases.", "cases.view", 6, 4, 4, 3,
        config={"limit": {"type": "number", "label": "Rows", "min": 3, "max": 20, "default": 6}})
def w_pcases(p, f, cfg):
    return {"kind": "cases", "items": _cases(p, f, OPEN_CASE, int(cfg.get("limit", 6))), "link": "/verification/cases?status=open", "demo": True}


@widget("ops_recent_cases", "Recent Cases", "Operations", "Most recently updated cases.", "cases.view", 7, 5, 4, 3,
        config={"limit": {"type": "number", "label": "Rows", "min": 3, "max": 20, "default": 7}})
def w_rcases(p, f, cfg):
    return {"kind": "cases", "items": _cases(p, f, OPEN_CASE + CLOSED_CASE, int(cfg.get("limit", 7)), "c.updated_at DESC"), "link": "/verification/cases", "demo": True}


@widget("ops_verification_progress", "Verification Progress", "Operations", "How cases move from detection to officer decision.", "cases.view", 5, 3, 3, 3)
def w_progress(p, f, cfg):
    stages = [("Generated", ("generated",)), ("Awaiting approval", ("pending_approval",)), ("Assigned", ("assigned",)), ("In field", ("in_field",)),
              ("Submitted", ("submitted",)), ("Closed", CLOSED_CASE)]
    return {"kind": "funnel", "stages": [{"label": l, "n": _case_count(p, f, s)} for l, s in stages], "link": "/verification/cases", "demo": True}


@widget("ops_field_assignments", "Field Assignments", "Operations", "Field tasks by status, including random QA-sample parcels.", "cases.view", 4, 3)
def w_field(p, f, cfg):
    params = {}
    w = geo_where(p, f, params)
    if "talathi" in p.roles and not p.can("cases.decide"):
        w += " AND fa.assignee_id=:me"; params["me"] = p.id
    rows = db.all(f"SELECT fa.status, fa.is_qa_sample, fa.due_at FROM field_assignments fa JOIN parcels pa ON pa.id=fa.parcel_id {GEO_JOIN} WHERE {w}", params)
    from ..util import now_iso
    nowi = now_iso()
    by = defaultdict(int)
    overdue = qa = 0
    for r in rows:
        by[r["status"]] += 1
        qa += r["is_qa_sample"]
        if r["status"] != "submitted" and r["due_at"] < nowi:
            overdue += 1
    return {"kind": "stats", "items": [{"label": "Assigned", "value": by["assigned"], "format": "int"}, {"label": "In progress", "value": by["in_progress"], "format": "int"},
                                       {"label": "Submitted", "value": by["submitted"], "format": "int"}, {"label": "Overdue", "value": overdue, "format": "int", "tone": "critical" if overdue else None},
                                       {"label": "QA-sample tasks", "value": qa, "format": "int"}], "link": "/verification/field", "demo": True}


@widget("ops_approval_queue", "Approval Queue", "Operations", "Items waiting for a human decision.", "cases.view", 4, 4, 3, 3)
def w_approvals(p, f, cfg):
    params = {}
    where = "a.status='pending'"
    ds = p.district_scope()
    if ds is not None:
        where += " AND (a.district_code IS NULL OR a.district_code IN (" + (",".join(f":d{i}" for i in range(len(ds))) or "''") + "))"
        params.update({f"d{i}": d for i, d in enumerate(ds)})
    if f.district:
        where += " AND (a.district_code IS NULL OR a.district_code=:fd)"; params["fd"] = f.district
    items = db.all(f"SELECT a.id, a.kind, a.title, a.approver_role, a.created_at FROM approvals a WHERE {where} ORDER BY a.created_at DESC LIMIT 8", params)
    total = db.scalar(f"SELECT COUNT(*) AS n FROM approvals a WHERE {where}", params)
    return {"kind": "list", "items": [{"title": i["title"], "meta": i["kind"].replace("_", " "), "time": i["created_at"], "badge": i["approver_role"].replace("_", " ")} for i in items],
            "total": total, "link": "/trust/approvals", "demo": True}


@widget("ops_officer_activity", "Officer Activity", "Operations", "Open and closed cases per assigned officer.", "cases.view", 4, 3)
def w_officers(p, f, cfg):
    params = {"s": f.season}
    w = geo_where(p, f, params)
    rows = db.all(f"""SELECT u.full_name AS name, SUM(CASE WHEN c.status IN ('assigned','in_field','submitted') THEN 1 ELSE 0 END) AS open,
        SUM(CASE WHEN c.status LIKE 'closed%' THEN 1 ELSE 0 END) AS closed FROM verification_cases c JOIN users u ON u.id=c.assigned_to
        JOIN parcels pa ON pa.id=c.parcel_id {GEO_JOIN} WHERE c.season_code=:s AND {w} GROUP BY u.full_name""", params)
    return {"kind": "bars", "rows": [{"key": r["name"], "label": r["name"], "values": {"Open": r["open"], "Closed": r["closed"]}, "total": r["open"] + r["closed"]} for r in rows],
            "unit": "cases", "demo": True}


@widget("ops_case_resolution", "Case Resolution Trends", "Operations", "Cases closed per week and outcome mix.", "cases.view", 6, 3, 4, 3)
def w_resolution(p, f, cfg):
    params = {}
    w = geo_where(p, f, params)
    rows = db.all(f"SELECT c.updated_at, c.status FROM verification_cases c JOIN parcels pa ON pa.id=c.parcel_id {GEO_JOIN} WHERE c.status LIKE 'closed%' AND {w}", params)
    from datetime import datetime
    by = defaultdict(lambda: defaultdict(int))
    for r in rows:
        d = datetime.fromisoformat(r["updated_at"])
        wk = f"{d.isocalendar()[0]}-W{d.isocalendar()[1]:02d}"
        by[wk][r["status"]] += 1
    series = list(CLOSED_CASE)
    return {"kind": "stacked", "rows": [{"key": k, "label": k, "values": {s: by[k].get(s, 0) for s in series}} for k in sorted(by)], "series": series, "demo": True}


# ------------------------------------------------------------------ AI
@widget("ai_agent_activity", "FasalAgent Activity", "AI", "Recent agent runs. LLM endpoint status is shown honestly.", "agents.view", 4, 4, 3, 3)
def w_agents(p, f, cfg):
    items = db.all("SELECT id, workflow, agent, status, started_at, duration_ms, trace_id FROM agent_runs ORDER BY started_at DESC LIMIT 8")
    llm = db.one("SELECT status FROM data_sources WHERE id='ds_llm'")
    return {"kind": "runs", "items": items, "llm_status": llm["status"] if llm else "not_configured", "link": "/ai/agents", "demo": True}


@widget("ai_processing_queue", "Processing Queue", "AI", "Ingestion and processing jobs by status.", "system.view", 4, 3)
def w_queue(p, f, cfg):
    rows = db.all("SELECT status, COUNT(*) AS n FROM ingestion_jobs GROUP BY status")
    d = {r["status"]: r["n"] for r in rows}
    recent = db.all("SELECT kind, status, started_at, finished_at FROM ingestion_jobs ORDER BY started_at DESC LIMIT 5")
    return {"kind": "queue", "counts": {s: d.get(s, 0) for s in ("queued", "running", "succeeded", "failed")}, "recent": recent, "link": "/admin/system-health", "demo": True}


@widget("ai_model_performance", "Model Performance", "AI", "Evaluation status of the production crop model.", "models.view", 4, 3)
def w_model(p, f, cfg):
    m = db.one("SELECT * FROM model_versions ORDER BY created_at DESC LIMIT 1")
    if not m:
        return {"kind": "empty", "reason": "No model is registered."}
    metrics = loads(m["metrics"], {})
    return {"kind": "model", "name": m["name"], "version": m["version"], "validation_status": m["validation_status"], "deployment_status": m["deployment_status"],
            "metrics": metrics, "training_dataset_ref": m["training_dataset_ref"], "link": "/trust/models", "demo": bool(m["is_demo"]),
            "note": "No independent ground-truth evaluation exists yet, so no accuracy figure is shown." if not metrics else None}


@widget("ai_prediction_confidence", "Prediction Confidence", "AI", "Mean model confidence by estimated crop.", "crops.view", 4, 3)
def w_predconf(p, f, cfg):
    params = {"s": f.season}
    w = geo_where(p, f, params)
    rows = db.all(f"SELECT cp.predicted_crop AS c, AVG(cp.confidence) AS m, COUNT(*) AS n FROM crop_predictions cp JOIN parcels pa ON pa.id=cp.parcel_id {GEO_JOIN} WHERE cp.season_code=:s AND cp.predicted_crop IS NOT NULL AND {w} GROUP BY cp.predicted_crop", params)
    meta = _crop_meta()
    return {"kind": "bars_simple", "rows": [{"label": meta[r["c"]]["name"], "n": round(r["m"] * 100, 1), "color": meta[r["c"]]["color"], "count": r["n"]} for r in rows],
            "unit": "% mean confidence", "max": 100, "demo": True}


@widget("ai_agent_status", "Agent Execution Status", "AI", "Agent runs by status in the last 48 hours.", "agents.view", 3, 3, 2, 2)
def w_agentstatus(p, f, cfg):
    rows = db.all("SELECT status, COUNT(*) AS n FROM agent_runs GROUP BY status")
    colors = {"succeeded": "#3FB68B", "failed": "#E5675B", "running": "#37C9E8", "awaiting_approval": "#D7A94D", "queued": "#777F8C"}
    return {"kind": "donut", "slices": [{"key": r["status"], "label": r["status"].replace("_", " "), "color": colors.get(r["status"], "#777F8C"), "value": r["n"]} for r in rows],
            "unit": "runs", "link": "/ai/agents", "demo": True}


# ------------------------------------------------------------------ REPORTING
@widget("rep_recent_reports", "Recent Reports", "Reporting", "Approved reports available to you.", "reports.view", 4, 3)
def w_reports(p, f, cfg):
    return {"kind": "empty", "reason": "No reports have been generated yet.", "action": "The Report Builder arrives in a later milestone.", "link": "/reports"}


@widget("rep_district_performance", "District Performance", "Reporting", "Cases, closure rate and average days to close by district.", "reports.view", 6, 3, 4, 3)
def w_dperf(p, f, cfg):
    params = {"s": f.season}
    w = geo_where(p, f, params)
    rows = db.all(f"""SELECT d.code, d.name, c.status, c.created_at, c.updated_at FROM verification_cases c JOIN parcels pa ON pa.id=c.parcel_id {GEO_JOIN}
        JOIN districts d ON d.code=t.district_code WHERE c.season_code=:s AND {w}""", params)
    from datetime import datetime
    agg = defaultdict(lambda: {"cases": 0, "closed": 0, "days": []})
    names = {}
    for r in rows:
        a = agg[r["code"]]
        names[r["code"]] = r["name"]
        a["cases"] += 1
        if r["status"].startswith("closed"):
            a["closed"] += 1
            a["days"].append((datetime.fromisoformat(r["updated_at"]) - datetime.fromisoformat(r["created_at"])).days)
    out = [{"name": names[k], "cases": v["cases"], "closed_pct": round(v["closed"] / v["cases"] * 100, 1) if v["cases"] else 0,
            "avg_days": round(sum(v["days"]) / len(v["days"]), 1) if v["days"] else None, "link": f"/verification/cases?district={k}"} for k, v in agg.items()]
    return {"kind": "table", "columns": [("name", "District"), ("cases", "Cases"), ("closed_pct", "Closed %"), ("avg_days", "Avg days to close")], "rows": out, "demo": True}


@widget("rep_historical_trends", "Historical Trends", "Reporting", "Potential-discrepancy and inconclusive rates by season.", "reports.view", 5, 3, 3, 3)
def w_hist(p, f, cfg):
    params = {}
    w = geo_where(p, f, params)
    rows = db.all(f"SELECT cp.season_code AS s, cp.outcome AS o, COUNT(*) AS n FROM crop_predictions cp JOIN parcels pa ON pa.id=cp.parcel_id {GEO_JOIN} WHERE {w} GROUP BY cp.season_code, cp.outcome", params)
    seasons = [r for r in db.all("SELECT code, name FROM seasons ORDER BY start_date")]
    by = defaultdict(dict)
    for r in rows:
        by[r["s"]][r["o"]] = r["n"]
    pts = []
    for s in seasons:
        if s["code"] not in by:
            continue
        tot = sum(by[s["code"]].values())
        pts.append({"label": s["name"], "potential_discrepancy": round(by[s["code"]].get("potential_discrepancy", 0) / tot * 100, 1),
                    "inconclusive": round(by[s["code"]].get("inconclusive", 0) / tot * 100, 1)})
    return {"kind": "lines", "points": pts, "series": ["potential_discrepancy", "inconclusive"], "unit": "% of assessed parcels", "demo": True}


@widget("sys_pipeline_health", "Data Pipeline Health", "Satellite", "Connection status of every integration and the latest jobs.", "system.view", 6, 4, 4, 3)
def w_pipeline(p, f, cfg):
    sources = db.all("SELECT id, name, kind, status, last_success_at, last_error FROM data_sources ORDER BY kind, name")
    return {"kind": "sources", "items": sources, "link": "/admin/data-sources", "demo": True}


def catalogue(p: Principal) -> list[dict]:
    return [{"type": w.type, "title": w.title, "category": w.category, "description": w.description, "w": w.w, "h": w.h, "min_w": w.min_w,
             "min_h": w.min_h, "config": w.config, "duplicable": w.duplicable, "allowed": p.can(w.perm), "permission": w.perm} for w in REGISTRY.values()]
