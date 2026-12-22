"""Projects inside workspaces: configuration, dataset roles, readiness and workflow status.

Everything here is computed from stored data. A stage is 'complete' only when its checks pass against real rows
(datasets, AOIs, jobs, models, verification runs, agent runs, reports); nothing is estimated.
"""
from __future__ import annotations

import re

from ..db import db, dumps, loads
from ..util import new_id, now_iso
from . import templates as TPL


def project_payload(p: dict, counts: bool = True) -> dict:
    out = {k: p[k] for k in ("id", "workspace_id", "name", "description", "category", "template", "status", "created_at", "updated_at")}
    out["config"] = loads(p["config"], {})
    out["settings"] = loads(p["settings"], {})
    out["state"] = loads(p["state"], {})
    cat = next((c for c in TPL.CATEGORIES if c["key"] == p["category"]), None)
    out["category_label"] = cat["label"] if cat else p["category"]
    if counts:
        q = {"p": p["id"]}
        out["counts"] = {
            "datasets": db.scalar("SELECT COUNT(*) AS n FROM geo_datasets WHERE project_id=:p", q) or 0,
            "aois": db.scalar("SELECT COUNT(*) AS n FROM aois WHERE project_id=:p", q) or 0,
            "jobs": db.scalar("SELECT COUNT(*) AS n FROM processing_jobs WHERE project_id=:p", q) or 0,
            "models": db.scalar("SELECT COUNT(*) AS n FROM project_models WHERE project_id=:p", q) or 0,
            "agent_runs": db.scalar("SELECT COUNT(*) AS n FROM project_agent_runs WHERE project_id=:p", q) or 0,
            "reports": db.scalar("SELECT COUNT(*) AS n FROM project_reports WHERE project_id=:p", q) or 0,
        }
    return out


def create_project(wid: str, user_id: str, name: str, description: str | None, category: str, template: str) -> dict:
    cfg, settings = TPL.instantiate(template)
    t = now_iso()
    row = {"id": new_id("prj"), "workspace_id": wid, "name": name, "description": description, "category": category,
           "template": template, "config": dumps(cfg), "settings": dumps(settings), "state": "{}", "status": "active",
           "created_by": user_id, "created_at": t, "updated_at": t}
    db.insert("projects", row)
    return db.one("SELECT * FROM projects WHERE id=:id", {"id": row["id"]})


def backfill_default_projects() -> None:
    """Data created before projects existed is kept: it moves into a 'General analysis' project of its workspace."""
    wids = {r["w"] for r in db.all(
        "SELECT workspace_id AS w FROM geo_datasets WHERE project_id IS NULL UNION SELECT workspace_id AS w FROM aois WHERE project_id IS NULL "
        "UNION SELECT workspace_id AS w FROM processing_jobs WHERE project_id IS NULL")}
    for wid in wids:
        w = db.one("SELECT * FROM workspaces WHERE id=:id", {"id": wid})
        if not w:
            continue
        p = db.one("SELECT * FROM projects WHERE workspace_id=:w AND template='generic_geospatial' ORDER BY created_at LIMIT 1", {"w": wid})
        if not p:
            p = create_project(wid, w.get("owner_id") or w.get("created_by"), "General analysis",
                               "Data and processing created before projects were introduced.", "custom", "generic_geospatial")
        for table in ("geo_datasets", "aois", "processing_jobs", "processing_presets"):
            db.execute(f"UPDATE {table} SET project_id=:p WHERE workspace_id=:w AND project_id IS NULL", {"p": p["id"], "w": wid})


# ====================================================================================================== roles
def _match_score(d: dict, role: dict) -> float:
    if d["status"] != "ready" or d["category"] != role.get("category"):
        return 0.0
    meta = loads(d["meta"], {}) if isinstance(d["meta"], str) else d["meta"]
    m = role.get("match") or {}
    s = 0.1
    hay = " ".join([d.get("name") or "", d.get("filename") or ""]).lower()
    names = [n.lower() for n in (meta.get("band_names") or []) if n]
    cols = [c.lower() for c in (meta.get("columns") or [])]
    props = [c.lower() for c in (meta.get("attributes") or [])] if isinstance(meta.get("attributes"), list) else \
        [c.lower() for c in (meta.get("attributes") or {}).keys()]
    for b in m.get("bands_like", []):
        if b.lower() in names:
            s += 0.4
    if m.get("min_bands") and (meta.get("bands") or 0) >= m["min_bands"]:
        s += 0.2
    for n in m.get("names_like", []):
        if re.search(rf"(^|[^a-z]){re.escape(n.lower())}", hay) or n.lower() in names:
            s += 0.3
    for c in m.get("columns_like", []):
        if any(c.lower() in x for x in cols + props):
            s += 0.5
    return min(s, 1.0)


def role_suggestions(project: dict, datasets: list[dict]) -> dict:
    cfg = loads(project["config"], {})
    out = {}
    for role in cfg.get("dataset_roles", []):
        ranked = sorted(((round(_match_score(d, role), 2), d["id"]) for d in datasets), reverse=True)
        out[role["key"]] = [{"dataset_id": did, "score": sc} for sc, did in ranked if sc >= 0.3][:5]
    return out


def scene_groups(datasets: list[dict]) -> list[dict]:
    """Single-band rasters on an identical grid (size + transform + CRS) that could be stacked into one scene."""
    groups: dict = {}
    used = set()
    for d in datasets:
        if d.get("origin") == "derived":
            used.update(loads(d.get("derived_from") or "[]", []))
    for d in datasets:
        if d["id"] in used:
            continue
        if d["status"] != "ready" or d["category"] != "raster" or d.get("origin") == "derived":
            continue
        meta = loads(d["meta"], {}) if isinstance(d["meta"], str) else d["meta"]
        if not meta.get("map_ready") or (meta.get("bands") or 0) != 1:
            continue
        key = (meta.get("width"), meta.get("height"), tuple(round(v, 9) for v in (meta.get("transform") or [])), dumps(meta.get("crs")))
        groups.setdefault(key, []).append(d)
    out = []
    for g in groups.values():
        if len(g) >= 2:
            out.append({"dataset_ids": [d["id"] for d in g], "names": [d["name"] for d in g],
                        "width": loads(g[0]["meta"], {}).get("width"), "height": loads(g[0]["meta"], {}).get("height")})
    return out


# ====================================================================================================== readiness
def readiness(project: dict) -> dict:
    cfg = loads(project["config"], {})
    rows = db.all("SELECT * FROM geo_datasets WHERE project_id=:p ORDER BY created_at", {"p": project["id"]})
    by_id = {r["id"]: r for r in rows}
    roles = []
    for role in cfg.get("dataset_roles", []):
        assigned = [r for r in rows if r.get("role") == role["key"]]
        ready = [r for r in assigned if r["status"] == "ready"]
        failed = [r for r in assigned if r["status"] == "failed"]
        synth = [r for r in ready if loads(r["meta"], {}).get("synthetic")]
        status = "validated" if ready else "invalid" if failed else "missing"
        roles.append({"key": role["key"], "label": role["label"], "required": role["required"], "hint": role.get("hint"),
                      "category": role.get("category"), "status": status, "datasets": [r["id"] for r in assigned],
                      "synthetic": bool(synth)})
    req = [r for r in roles if r["required"]]
    stats = {
        "total": len(rows),
        "ready": sum(1 for r in rows if r["status"] == "ready"),
        "failed": sum(1 for r in rows if r["status"] == "failed"),
        "derived": sum(1 for r in rows if (r.get("origin") or "upload") == "derived"),
        "synthetic": sum(1 for r in rows if loads(r["meta"], {}).get("synthetic")),
        "unassigned": sum(1 for r in rows if not r.get("role") and r["status"] == "ready" and (r.get("origin") or "upload") != "derived"),
        "required_met": sum(1 for r in req if r["status"] == "validated"),
        "required_total": len(req),
    }
    warnings = []
    for r in rows:
        m = loads(r["meta"], {})
        if r["status"] == "failed":
            warnings.append({"dataset_id": r["id"], "level": "error", "msg": f"{r['name']}: {r['error']}"})
        elif m.get("note"):
            warnings.append({"dataset_id": r["id"], "level": "warning", "msg": f"{r['name']}: {m['note']}"})
        if m.get("synthetic"):
            warnings.append({"dataset_id": r["id"], "level": "info", "msg": f"{r['name']} is synthetic test data."})
    return {"roles": roles, "stats": stats, "warnings": warnings[:50],
            "suggestions": role_suggestions(project, rows), "scene_groups": scene_groups(rows),
            "names": {r["id"]: r["name"] for r in rows}}


# ====================================================================================================== status
def _check(project: dict, c: dict) -> tuple[bool, str]:
    pid = project["id"]
    t = c["type"]
    if t == "project":
        return True, "Project created"
    if t == "any_ready":
        q = "SELECT COUNT(*) AS n FROM geo_datasets WHERE project_id=:p AND status='ready'" + (" AND category=:c" if c.get("category") else "")
        n = db.scalar(q, {"p": pid, "c": c.get("category")}) or 0
        return n > 0, f"{n} validated dataset(s)" if n else "No validated dataset yet"
    if t == "roles":
        cfg = loads(project["config"], {})
        labels = {r["key"]: r["label"] for r in cfg.get("dataset_roles", [])}
        missing = [labels.get(k, k) for k in c["roles"]
                   if not db.scalar("SELECT COUNT(*) AS n FROM geo_datasets WHERE project_id=:p AND role=:r AND status='ready'", {"p": pid, "r": k})]
        return not missing, "All required roles have validated data" if not missing else "Missing: " + ", ".join(missing)
    if t == "aoi_confirmed":
        n = db.scalar("SELECT COUNT(*) AS n FROM aois WHERE project_id=:p AND confirmed=1", {"p": pid}) or 0
        return n > 0, "Area of interest confirmed" if n else "No confirmed area of interest"
    if t == "job":
        n = db.scalar("SELECT COUNT(*) AS n FROM processing_jobs WHERE project_id=:p AND kind=:k AND status='succeeded'", {"p": pid, "k": c["kind"]}) or 0
        label = {"parcel_features": "Parcel features computed", "predict": "Predictions produced", "aoi_processing": "Processing run completed",
                 "stack": "Scene stacked"}.get(c["kind"], c["kind"])
        return n > 0, label if n else f"Not yet: {label.lower()}"
    if t == "model":
        q = "SELECT COUNT(*) AS n FROM project_models WHERE project_id=:p AND task=:t" + (" AND status='approved'" if c.get("approved") else "")
        n = db.scalar(q, {"p": pid, "t": c["task"]}) or 0
        if n:
            return True, "Approved model available" if c.get("approved") else "Model trained"
        trained = db.scalar("SELECT COUNT(*) AS n FROM project_models WHERE project_id=:p AND task=:t", {"p": pid, "t": c["task"]}) or 0
        return False, "Trained model waiting for approval" if trained else "No model trained yet"
    if t == "verification":
        n = db.scalar("SELECT COUNT(*) AS n FROM project_verification_runs WHERE project_id=:p", {"p": pid}) or 0
        return n > 0, "Verification run completed" if n else "No verification run yet"
    if t == "agent_run":
        q = "SELECT COUNT(*) AS n FROM project_agent_runs WHERE project_id=:p" + (" AND status=:s" if c.get("status") else "")
        n = db.scalar(q, {"p": pid, "s": c.get("status")}) or 0
        if n:
            return True, "Agent run completed"
        w = db.scalar("SELECT COUNT(*) AS n FROM project_agent_runs WHERE project_id=:p AND status='waiting_approval'", {"p": pid}) or 0
        return False, "Agent run waiting for approval" if w else "No completed agent run"
    if t == "report":
        n = db.scalar("SELECT COUNT(*) AS n FROM project_reports WHERE project_id=:p", {"p": pid}) or 0
        return n > 0, f"{n} report(s)" if n else "No report yet"
    return False, f"Unknown check {t}"


def project_status(project: dict) -> dict:
    cfg = loads(project["config"], {})
    stages = []
    complete = {}
    for s in cfg.get("stages", []):
        if s.get("planned"):
            stages.append({**s, "status": "planned", "checks": [], "met": False})
            complete[s["key"]] = False
            continue
        res = [{"type": c["type"], **dict(zip(("met", "message"), _check(project, c)))} for c in s.get("checks", [])]
        met = all(r["met"] for r in res) if res else False
        deps_ok = all(complete.get(d, False) for d in s.get("depends_on", []))
        status = "complete" if met else ("available" if deps_ok else "blocked")
        complete[s["key"]] = met
        stages.append({**s, "checks": res, "met": met, "status": status,
                       "blocked_by": [d for d in s.get("depends_on", []) if not complete.get(d, False)]})
    actionable = [s for s in stages if s["status"] in ("available",)]
    nxt = actionable[0] if actionable else None
    done = sum(1 for s in stages if s["status"] == "complete")
    counted = sum(1 for s in stages if s["status"] != "planned")
    return {"project_id": project["id"], "stages": stages, "next": nxt["key"] if nxt else None,
            "completed": done, "total": counted, "percent": round(100 * done / counted) if counted else 0}
