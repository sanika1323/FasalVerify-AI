"""FasalAgent — the Supervisor–Specialist agent workflow from the FasalVerify Agentic AI Architecture (Phase 1 MVP).

  Supervisor Agent (FasalAgent) routes work to four specialist agents and owns retries and escalation:
    1. Orchestrator Agent        – checks required outputs are present, triggers approved services, manages retries/limits
    2. Crop Intelligence Agent   – evidence-based summaries of FasalFusion / FasalHealth outputs (English + Marathi)
    3. DCS Reconciliation Agent  – organises FasalVerify discrepancy evidence into cases (never declares records wrong)
    4. Field Investigation Agent – prioritised worklist + inspection instructions, routed for District Officer approval
    5. Reporting Agent           – detailed report drafts (HTML for print/PDF, CSV) from approved data
  FasalTrust is the tool gateway: every tool call is checked against the agent's approved tool list and the signed-in
  user's workspace role, its inputs/outputs are stored with a SHA-256, and it is written to the tamper-evident audit chain.

Agents do not classify imagery, compute indices or invent scores: every number they report comes from a tool that reads
stored outputs of the ML/geospatial services. Text is produced from templates filled with those tool outputs (no LLM is
required; one can be added later to rephrase summaries, but numbers must still come from tools).
"""
from __future__ import annotations

import hashlib
import html
import json
import math
import threading
import time
import traceback
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .. import audit
from ..db import db, dumps, loads
from ..util import new_id, now_iso
from . import geodata as G

APPROVER_ROLES = ["owner", "admin", "agri_officer"]      # District Agriculture Officer and workspace managers
RUN_ROLES = {"owner", "admin", "agri_officer", "data_analyst", "gis_analyst"}

AGENTS = {
    "supervisor": {"label": "Supervisor Agent (FasalAgent)", "role": "Routes work to the specialist agents, manages retries and escalates failures.",
                   "tools": []},
    "orchestrator": {"label": "Orchestrator Agent", "role": "Coordinates the workflow; checks required outputs; manages retries, time limits and escalation.",
                     "tools": ["project.status", "pipeline.latest", "pipeline.run_predictions", "pipeline.run_verification"]},
    "crop_intelligence": {"label": "Crop Intelligence Agent", "role": "Evidence-based summaries of crop, sown status, growth stage and stress (English and Marathi).",
                          "tools": ["intelligence.prediction_summary", "intelligence.weather_summary"]},
    "dcs_reconciliation": {"label": "DCS Reconciliation Agent", "role": "Organises discrepancy evidence into verification cases without declaring records incorrect.",
                           "tools": ["verification.case_summary", "verification.case_evidence"]},
    "field_investigation": {"label": "Field Investigation Agent", "role": "Prepares prioritised field worklists and inspection instructions for District Officer approval.",
                            "tools": ["field.worklist_draft", "governance.request_approval"]},
    "reporting": {"label": "Reporting Agent", "role": "Prepares detailed village/district summaries and PDF/CSV report drafts from approved data.",
                  "tools": ["report.build_draft", "governance.request_approval"]},
}
SEQUENCE = ["orchestrator", "crop_intelligence", "dcs_reconciliation", "field_investigation", "reporting"]
FORBIDDEN = ("fraud", "fraudulent", "fake", "cheat", "false declaration", "culprit", "guilty", "illegal")
TOOL_TIMEOUT_S = 600
MAX_ATTEMPTS = 3

_pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="fv-agents")
_resume = threading.Event()

MR = {"Cotton": "कापूस", "Tur (Pigeon pea)": "तूर", "Gram (Chana)": "हरभरा", "Orange (orchard)": "संत्रा (फळबाग)", "Fallow / harvested": "पडीक / काढणी झालेले",
      "Wheat": "गहू", "Soybean": "सोयाबीन", "match": "जुळते", "discrepancy": "विसंगती", "inconclusive": "अनिर्णित", "not_assessable": "मूल्यांकन शक्य नाही"}


class ToolDenied(Exception):
    pass


class Escalation(Exception):
    pass


# ================================================================================================ FasalTrust gateway
class Run:
    def __init__(self, rid: str):
        self.row = db.one("SELECT * FROM project_agent_runs WHERE id=:id", {"id": rid})
        self.id = rid
        self.project = db.one("SELECT * FROM projects WHERE id=:id", {"id": self.row["project_id"]})
        self.state = loads(self.row["state"], {})
        self.user_id = self.row["started_by"]
        m = db.one("SELECT role FROM workspace_members WHERE workspace_id=:w AND user_id=:u", {"w": self.project["workspace_id"], "u": self.user_id})
        self.role = m["role"] if m else None
        self.user = db.one("SELECT id, email FROM users WHERE id=:id", {"id": self.user_id})

    def save(self, **extra):
        row = {"state": dumps(G._jsonable(self.state)), "id": self.id, **extra}
        sets = ", ".join(f"{k}=:{k}" for k in row if k != "id")
        db.execute(f"UPDATE project_agent_runs SET {sets} WHERE id=:id", row)

    def step(self, agent: str, kind: str, title: str, *, tool=None, inp=None, out=None, evidence=None, status="done", attempt=1, error=None,
             started=None, finished=None) -> str:
        seq = (db.scalar("SELECT MAX(seq) AS s FROM project_agent_steps WHERE run_id=:r", {"r": self.id}) or 0) + 1
        out_json = dumps(G._jsonable(out or {}))
        sid = new_id("stp")
        st = started or now_iso(); fin = finished or now_iso()
        db.insert("project_agent_steps", {"id": sid, "run_id": self.id, "seq": seq, "agent": agent, "kind": kind, "tool": tool, "title": title,
                                          "input": dumps(G._jsonable(inp or {})), "output": out_json, "evidence": dumps(G._jsonable(evidence or [])),
                                          "output_sha256": hashlib.sha256(out_json.encode()).hexdigest(), "status": status, "attempt": attempt,
                                          "started_at": st, "finished_at": fin, "duration_ms": None, "error": error})
        return sid

    def call(self, agent: str, tool: str, args: dict | None = None, title: str | None = None):
        """FasalTrust: allow-list + role check, retries, timing, evidence hash and audit for one tool call."""
        args = args or {}
        if tool not in AGENTS[agent]["tools"]:
            self.step(agent, "error", f"Tool {tool} refused", tool=tool, inp=args, status="refused", error="Tool not approved for this agent")
            raise ToolDenied(f"{AGENTS[agent]['label']} is not approved to use {tool}.")
        if self.role not in RUN_ROLES:
            raise ToolDenied("The user who started this run no longer has a role that may run agents.")
        fn = TOOLS[tool]
        last = None
        for attempt in range(1, MAX_ATTEMPTS + 1):
            t0 = time.time(); started = now_iso()
            try:
                out = fn(self, **args)
                dur = int((time.time() - t0) * 1000)
                if dur > TOOL_TIMEOUT_S * 1000:
                    raise TimeoutError(f"{tool} exceeded its {TOOL_TIMEOUT_S} s limit")
                _guard_language(out)
                sid = self.step(agent, "tool", title or TOOL_TITLES.get(tool, tool), tool=tool, inp=args, out=out,
                                evidence=out.get("evidence") if isinstance(out, dict) else None, attempt=attempt, started=started)
                db.execute("UPDATE project_agent_steps SET duration_ms=:d WHERE id=:id", {"d": dur, "id": sid})
                audit.record("agent.tool_call", "agents", actor_email=f"agent:{agent}", entity_type="agent_run", entity_id=self.id,
                             detail={"agent": agent, "tool": tool, "step": sid, "attempt": attempt, "on_behalf_of": self.user_id,
                                     "output_sha256": hashlib.sha256(dumps(G._jsonable(out)).encode()).hexdigest()})
                return out
            except (ToolDenied, Escalation):
                raise
            except Exception as e:                                      # noqa: BLE001
                last = e
                self.step(agent, "error", f"{TOOL_TITLES.get(tool, tool)} failed (attempt {attempt}/{MAX_ATTEMPTS})", tool=tool, inp=args,
                          status="retrying" if attempt < MAX_ATTEMPTS else "failed", attempt=attempt, error=str(e)[:500], started=started)
                time.sleep(min(2 ** attempt * 0.2, 2))
        raise Escalation(f"{TOOL_TITLES.get(tool, tool)} failed after {MAX_ATTEMPTS} attempts: {last}")


def _guard_language(out) -> None:
    txt = json.dumps(out, ensure_ascii=False).lower() if not isinstance(out, str) else out.lower()
    for w in FORBIDDEN:
        if w in txt:
            raise ToolDenied(f"Output blocked by FasalTrust: wording “{w}” is not allowed in agent outputs.")


# ================================================================================================ tools
def t_project_status(run: Run):
    from . import platform as PL
    st = PL.project_status(run.project)
    return {"completed": st["completed"], "total": st["total"], "next": st["next"],
            "stages": [{"key": s["key"], "status": s["status"]} for s in st["stages"]]}


def _latest(pid, kind):
    return db.one("SELECT * FROM processing_jobs WHERE project_id=:p AND kind=:k AND status='succeeded' ORDER BY finished_at DESC LIMIT 1", {"p": pid, "k": kind})


def t_pipeline_latest(run: Run):
    pid = run.project["id"]
    f = _latest(pid, "parcel_features"); p = _latest(pid, "predict")
    models = db.all("SELECT id, task, name, version, status, sha256, created_at, decided_at FROM project_models WHERE project_id=:p AND status='approved'", {"p": pid})
    v = db.one("SELECT * FROM project_verification_runs WHERE project_id=:p ORDER BY created_at DESC LIMIT 1", {"p": pid})
    return {"features_job": f and {"id": f["id"], "finished_at": f["finished_at"], "parcels": loads(f["summary"], {}).get("parcels")},
            "predict_job": p and {"id": p["id"], "finished_at": p["finished_at"], "models": loads(p["summary"], {}).get("models")},
            "approved_models": models,
            "verification_run": v and {"id": v["id"], "created_at": v["created_at"], "predict_job_id": loads(v["summary"], {}).get("predict_job_id")},
            "dcs_datasets": [r["id"] for r in db.all("SELECT id FROM geo_datasets WHERE project_id=:p AND role='dcs' AND status='ready'", {"p": pid})],
            "evidence": [x for x in [f and f"job:{f['id']}", p and f"job:{p['id']}", v and f"verification:{v['id']}"] if x]}


def _submit_and_wait(run: Run, kind: str, config: dict, label: str) -> dict:
    jid = new_id("job")
    db.insert("processing_jobs", {"id": jid, "workspace_id": run.project["workspace_id"], "project_id": run.project["id"], "kind": kind, "label": label,
                                  "aoi_id": "", "aoi_snapshot": "{}", "config": dumps(config), "status": "queued", "progress": 0,
                                  "created_by": run.user_id, "created_at": now_iso()})
    G.submit(jid)
    t0 = time.time()
    while time.time() - t0 < TOOL_TIMEOUT_S:
        j = db.one("SELECT status, error, summary FROM processing_jobs WHERE id=:id", {"id": jid})
        if j["status"] in ("succeeded", "failed", "cancelled"):
            if j["status"] != "succeeded":
                raise RuntimeError(f"{label} {j['status']}: {j['error'] or ''}")
            return {"job_id": jid, "summary": loads(j["summary"], {})}
        time.sleep(0.5)
    raise TimeoutError(f"{label} did not finish within {TOOL_TIMEOUT_S} s")


def t_run_predictions(run: Run, features_job_id: str, model_ids: dict):
    r = _submit_and_wait(run, "predict", {"features_job_id": features_job_id, "model_ids": model_ids}, "Predictions (requested by Orchestrator Agent)")
    return {"job_id": r["job_id"], "parcels": r["summary"].get("parcels"), "distribution": r["summary"].get("distribution"),
            "evidence": [f"job:{r['job_id']}"]}


def t_run_verification(run: Run, predict_job_id: str, dcs_dataset_id: str):
    r = _submit_and_wait(run, "verify", {"predict_job_id": predict_job_id, "dcs_dataset_id": dcs_dataset_id}, "DCS verification (requested by Orchestrator Agent)")
    return {"job_id": r["job_id"], "run_id": r["summary"].get("run_id"), "outcomes": r["summary"].get("outcomes"),
            "evidence": [f"job:{r['job_id']}", f"verification:{r['summary'].get('run_id')}"]}


def _pred_rows(job):
    from . import ml as ML
    out = next(o for o in loads(job["outputs"], []) if o["role"] == "predictions")
    return ML.read_features(out["path"])[1]


def t_prediction_summary(run: Run, predict_job_id: str):
    return prediction_summary(run.project["id"], predict_job_id)


def prediction_summary(project_id: str, predict_job_id: str) -> dict:
    from . import ml as ML
    from .pipelines import _features_file
    pj = db.one("SELECT * FROM processing_jobs WHERE id=:id AND project_id=:p", {"id": predict_job_id, "p": project_id})
    if not pj:
        raise ValueError("Prediction run not found in this project.")
    rows = _pred_rows(pj); s = loads(pj["summary"], {})
    fj = db.one("SELECT * FROM processing_jobs WHERE id=:id", {"id": s.get("features_job_id")})
    area = {r["parcel_id"]: ML._num(r.get("area_ha")) for r in ML.read_features(_features_file(fj))[1]}
    by_crop = defaultdict(lambda: {"parcels": 0, "area_ha": 0.0, "conf": []})
    low = 0; na = 0
    for r in rows:
        c = r.get("crop_type") or ""
        if not c:
            na += 1; continue
        b = by_crop[c]; b["parcels"] += 1; b["area_ha"] += area.get(r["parcel_id"], 0) or 0
        cf = ML._num(r.get("crop_type_confidence"))
        b["conf"].append(cf)
        if cf < 0.6:
            low += 1
    crops = [{"crop": c, "parcels": v["parcels"], "area_ha": round(v["area_ha"], 2), "mean_confidence": round(sum(v["conf"]) / len(v["conf"]), 3)}
             for c, v in sorted(by_crop.items(), key=lambda kv: -kv[1]["area_ha"])]
    models = [db.one("SELECT id, name, version, algorithm, sha256, metrics FROM project_models WHERE id=:id", {"id": mid})
              for mid in (s.get("models") or {}).values()]
    model_cards = [{"id": m["id"], "name": m["name"], "version": m["version"], "algorithm": m["algorithm"], "sha256": m["sha256"],
                    "cv_accuracy": loads(m["metrics"], {}).get("accuracy"), "cv_macro_f1": loads(m["metrics"], {}).get("macro_f1"),
                    "cv": loads(m["metrics"], {}).get("cv")} for m in models if m]
    extra = {}
    for task in ("sown_status", "growth_stage"):
        if task in (s.get("tasks") or []):
            extra[task] = dict(Counter(r.get(task) for r in rows if r.get(task)))
    conf_hist = [0] * 10
    for r in rows:
        cf = ML._num(r.get("crop_type_confidence"))
        if cf == cf:
            conf_hist[min(9, int(cf * 10))] += 1
    return {"parcels": len(rows), "assessed": len(rows) - na, "not_assessable": na, "low_confidence": low, "crops": crops, **extra,
            "confidence_histogram": conf_hist, "weather": (loads(fj["summary"], {}).get("weather") or {}),
            "health": s.get("health"), "models": model_cards, "evidence": [f"job:{predict_job_id}"] + [f"model:{m['id']}" for m in model_cards]}


def t_weather_summary(run: Run, features_job_id: str):
    fj = db.one("SELECT summary FROM processing_jobs WHERE id=:id AND project_id=:p", {"id": features_job_id, "p": run.project["id"]})
    w = loads(fj["summary"], {}).get("weather") or {}
    return {"available": bool(w), "period": w.get("period"), "indicators": w.get("indicators"), "monthly_rain_mm": w.get("monthly_rain_mm"),
            "source": w.get("source"), "evidence": [f"job:{features_job_id}"]}


def t_case_summary(run: Run, verification_run_id: str):
    cases = db.all("SELECT * FROM project_cases WHERE run_id=:r AND project_id=:p", {"r": verification_run_id, "p": run.project["id"]})
    out = Counter(c["outcome"] for c in cases)
    pairs = Counter(); reasons = Counter()
    for c in cases:
        e = loads(c["evidence"], {})
        if c["outcome"] == "discrepancy":
            pairs[(e.get("declared_crop") or "(none)", e.get("estimated_crop") or "(none)")] += 1
        for r in loads(c["reasons"], []):
            key = ("Crop differs from declaration" if r.startswith("Declared ") and "estimated" in r else
                   "Appears not sown" if "not sown" in r else "Declared area differs" if r.startswith("Declared area") else
                   "Mixed / intercrop declared" if "Mixed" in r else "Low model confidence" if "confidence" in r else
                   "Insufficient valid pixels" if "valid pixels" in r else "No crop declared" if r.startswith("No crop declared") else
                   "Crop not mapped" if "mapping" in r else "Outside analysed area" if "outside" in r else "Other")
            reasons[key] += 1
    vr = db.one("SELECT summary FROM project_verification_runs WHERE id=:id", {"id": verification_run_id})
    return {"total": len(cases), "outcomes": dict(out), "top_pairs": [{"declared": a, "estimated": b, "count": n} for (a, b), n in pairs.most_common(8)],
            "reasons": dict(reasons.most_common()), "synthetic": loads(vr["summary"], {}).get("synthetic"),
            "evidence": [f"verification:{verification_run_id}"]}


def t_case_evidence(run: Run, verification_run_id: str, limit: int = 40):
    rows = db.all("SELECT * FROM project_cases WHERE run_id=:r AND project_id=:p AND outcome IN ('discrepancy','inconclusive') "
                  "ORDER BY priority DESC LIMIT :n", {"r": verification_run_id, "p": run.project["id"], "n": limit})
    cases = []
    for c in rows:
        e = loads(c["evidence"], {})
        cases.append({"case_id": c["id"], "parcel_id": c["parcel_id"], "dcs_id": c["dcs_id"], "outcome": c["outcome"], "priority": c["priority"],
                      "reasons": loads(c["reasons"], []), "declared_crop": e.get("declared_crop"), "estimated_crop": e.get("estimated_crop"),
                      "confidence": e.get("confidence"), "valid_fraction": e.get("valid_fraction"), "ndvi": e.get("ndvi"), "vh_db": e.get("vh_db"),
                      "model": e.get("model")})
    return {"cases": cases, "evidence": [f"case:{c['case_id']}" for c in cases]}


INSTRUCTIONS = [
    ("not sown", "Check whether the parcel is sown. If sown, note the crop and approximate emergence date; if not, record it as fallow."),
    ("Declared area", "Walk the parcel boundary or check the survey record; note whether part of the parcel is under another crop or use."),
    ("Mixed", "Record each crop present and its approximate share of the parcel (intercropping)."),
    ("estimated", "Identify the crop standing in the field; photograph the canopy at the parcel centre and one edge."),
    ("No crop declared", "Identify any crop present; note whether the parcel is cultivated this season."),
    ("confidence", "Identify the crop standing in the field; the satellite estimate was uncertain."),
]


def _instructions(reasons: list[str]) -> list[str]:
    out = []
    for key, text in INSTRUCTIONS:
        if any(key in r for r in reasons) and text not in out:
            out.append(text)
    out.append("Take geotagged photographs (north, centre, crop close-up) and record observations in the app. Do not change the DCS record.")
    return out


def t_worklist_draft(run: Run, verification_run_id: str, max_parcels: int = 25):
    rows = db.all("SELECT * FROM project_cases WHERE run_id=:r AND project_id=:p AND outcome IN ('discrepancy','inconclusive') AND status='open' "
                  "ORDER BY CASE outcome WHEN 'discrepancy' THEN 0 ELSE 1 END, priority DESC LIMIT :n",
                  {"r": verification_run_id, "p": run.project["id"], "n": max_parcels})
    items = []
    for c in rows:
        e = loads(c["evidence"], {})
        items.append({"case_id": c["id"], "parcel_id": c["parcel_id"], "survey_no": e.get("survey_no"), "village": e.get("village"),
                      "outcome": c["outcome"], "priority": c["priority"], "reasons": loads(c["reasons"], []),
                      "instructions": _instructions(loads(c["reasons"], []))})
    # visiting order: nearest-neighbour route over parcel centroids (from the feature run)
    cents = _centroids(run)
    pts = [(i, cents.get(it["parcel_id"])) for i, it in enumerate(items)]
    pts = [(i, p) for i, p in pts if p]
    order = []
    if pts:
        cur = pts.pop(0); order.append(cur[0])
        while pts:
            j = min(range(len(pts)), key=lambda k: (pts[k][1][0] - cur[1][0]) ** 2 + (pts[k][1][1] - cur[1][1]) ** 2)
            cur = pts.pop(j); order.append(cur[0])
    order += [i for i in range(len(items)) if i not in order]
    ordered = [dict(items[i], visit=n + 1, lon=(cents.get(items[i]["parcel_id"]) or (None, None))[0],
                    lat=(cents.get(items[i]["parcel_id"]) or (None, None))[1]) for n, i in enumerate(order)]
    return {"items": ordered, "count": len(ordered), "criteria": f"Highest-priority discrepancies first, then inconclusive cases; at most {max_parcels}.",
            "evidence": [f"case:{it['case_id']}" for it in ordered]}


def _centroids(run: Run) -> dict:
    from . import ml as ML
    from .pipelines import _features_file
    f = _latest(run.project["id"], "parcel_features")
    if not f:
        return {}
    rows = ML.read_features(_features_file(f))[1]
    return {r["parcel_id"]: (ML._num(r.get("centroid_lon")), ML._num(r.get("centroid_lat"))) for r in rows}


def t_request_approval(run: Run, kind: str, title: str, subject: dict):
    aid = new_id("apr")
    db.insert("project_approvals", {"id": aid, "project_id": run.project["id"], "run_id": run.id, "kind": kind, "title": title,
                                    "subject": dumps(G._jsonable(subject)), "required_roles": dumps(APPROVER_ROLES), "status": "pending",
                                    "requested_by": f"agent:{'field_investigation' if kind == 'worklist' else 'reporting'}",
                                    "requested_at": now_iso()})
    audit.record("approval.requested", "governance", actor_email="agent:fasalagent", entity_type="approval", entity_id=aid,
                 detail={"kind": kind, "run": run.id, "project": run.project["id"]})
    return {"approval_id": aid, "status": "pending", "required_roles": APPROVER_ROLES, "evidence": [f"approval:{aid}"]}


def t_build_report(run: Run):
    return build_report(run)


TOOLS = {
    "project.status": t_project_status, "pipeline.latest": t_pipeline_latest, "pipeline.run_predictions": t_run_predictions,
    "pipeline.run_verification": t_run_verification, "intelligence.prediction_summary": t_prediction_summary,
    "intelligence.weather_summary": t_weather_summary, "verification.case_summary": t_case_summary,
    "verification.case_evidence": t_case_evidence, "field.worklist_draft": t_worklist_draft,
    "governance.request_approval": t_request_approval, "report.build_draft": t_build_report,
}
TOOL_TITLES = {
    "project.status": "Read project workflow status", "pipeline.latest": "Check required outputs are present",
    "pipeline.run_predictions": "Run approved FasalFusion models", "pipeline.run_verification": "Run FasalVerify DCS comparison",
    "intelligence.prediction_summary": "Summarise crop, sown status and health outputs", "intelligence.weather_summary": "Read weather indicators",
    "verification.case_summary": "Summarise verification outcomes", "verification.case_evidence": "Collect evidence for priority cases",
    "field.worklist_draft": "Draft prioritised field worklist", "governance.request_approval": "Request human approval",
    "report.build_draft": "Build report draft",
}


# ================================================================================================ narrative (templates)
def _pct(a, b):
    return f"{100 * a / b:.0f} %" if b else "—"


def crop_summary_text(s: dict, w: dict) -> dict:
    tot_area = sum(c["area_ha"] for c in s["crops"]) or 0
    top = s["crops"][:4]
    en = [f"{s['assessed']} of {s['parcels']} parcels were assessed ({s['not_assessable']} not assessable because of insufficient valid pixels)."]
    if top:
        en.append("Estimated crop area: " + "; ".join(f"{c['crop']} {c['area_ha']:.1f} ha ({c['parcels']} parcels, mean confidence {c['mean_confidence']:.2f})" for c in top) + ".")
    en.append(f"{s['low_confidence']} parcel estimates have confidence below 0.60 and should be treated as uncertain.")
    h = s.get("health") or {}
    if h.get("water_stress"):
        ws = h["water_stress"]
        en.append(f"NDMI water-stress signal: {ws.get('possible water stress', 0)} parcels flagged; {sum(v for k, v in ws.items() if k.startswith('unavailable'))} unavailable because of cloud or data limits (not guessed).")
    if w.get("available"):
        ind = w.get("indicators") or {}
        en.append(f"Weather ({w.get('period')}): {ind.get('rain_total_mm', '—')} mm total rain, {ind.get('rain_last30_mm', '—')} mm in the last 30 days, "
                  f"longest dry spell in the last 60 days {ind.get('longest_dry_spell_last60_days', '—')} days. A drought classification needs a long-term normal, which was not provided.")
    mr = [f"{s['parcels']} पैकी {s['assessed']} भूखंडांचे मूल्यांकन केले ({s['not_assessable']} भूखंडांसाठी पुरेसे वैध पिक्सेल नाहीत)."]
    if top:
        mr.append("अंदाजित पीक क्षेत्र: " + "; ".join(f"{MR.get(c['crop'], c['crop'])} {c['area_ha']:.1f} हेक्टर ({c['parcels']} भूखंड)" for c in top) + ".")
    mr.append(f"{s['low_confidence']} भूखंडांच्या अंदाजाची विश्वसनीयता 0.60 पेक्षा कमी आहे; ते अनिश्चित मानावेत.")
    return {"en": " ".join(en), "mr": " ".join(mr), "total_area_ha": round(tot_area, 2)}


def case_summary_text(c: dict) -> dict:
    o = c["outcomes"]; t = c["total"]
    en = (f"{t} DCS declarations were compared with the satellite estimates: {o.get('match', 0)} match ({_pct(o.get('match', 0), t)}), "
          f"{o.get('discrepancy', 0)} show a discrepancy, {o.get('inconclusive', 0)} are inconclusive and {o.get('not_assessable', 0)} could not be assessed. "
          "A discrepancy means the declaration and the estimate differ and the parcel needs field verification; it is not a finding about the declarant.")
    if c["top_pairs"]:
        en += " Most frequent differences: " + "; ".join(f"declared {p['declared']} / estimated {p['estimated']} ({p['count']})" for p in c["top_pairs"][:4]) + "."
    if c.get("synthetic"):
        en += " The DCS records used are SYNTHETIC test data."
    mr = (f"{t} पीक नोंदींची उपग्रह अंदाजांशी तुलना केली: {o.get('match', 0)} {MR['match']}, {o.get('discrepancy', 0)} {MR['discrepancy']}, "
          f"{o.get('inconclusive', 0)} {MR['inconclusive']}, {o.get('not_assessable', 0)} {MR['not_assessable']}. विसंगती म्हणजे क्षेत्र पडताळणी आवश्यक आहे; तो कोणाबद्दलचा निष्कर्ष नाही.")
    return {"en": en, "mr": mr}


# ================================================================================================ supervisor
def start(project: dict, user, goal: str, options: dict) -> dict:
    rid = new_id("agr")
    db.insert("project_agent_runs", {"id": rid, "project_id": project["id"], "goal": goal, "status": "queued", "current_agent": "supervisor",
                                     "state": dumps({"options": options, "done": [], "outputs": {}}), "error": None, "started_by": user.id,
                                     "created_at": now_iso(), "finished_at": None})
    audit.record("agent.run_started", "agents", actor=user, entity_type="agent_run", entity_id=rid, detail={"project": project["id"], "goal": goal})
    _pool.submit(_execute, rid)
    return db.one("SELECT * FROM project_agent_runs WHERE id=:id", {"id": rid})


def resume(rid: str) -> None:
    _pool.submit(_execute, rid)


def _route(run: Run, agent: str, why: str):
    run.step("supervisor", "route", f"Route to {AGENTS[agent]['label']}", out={"to": agent, "reason": why})
    run.save(current_agent=agent)


def _execute(rid: str) -> None:
    run = None
    try:
        run = Run(rid)
        st = run.state
        run.save(status="running")
        if not st["done"]:
            run.step("supervisor", "route", "Plan", out={"sequence": SEQUENCE, "goal": run.row["goal"],
                     "governance": "Agents prepare drafts only. District Officer approval is required for worklists; DCS records are never modified."})
        out = st["outputs"]
        opts = st.get("options") or {}
        # 1 · Orchestrator -------------------------------------------------------------------------------
        if "orchestrator" not in st["done"]:
            _route(run, "orchestrator", "Check that the required outputs exist before analysis.")
            run.call("orchestrator", "project.status")
            lt = run.call("orchestrator", "pipeline.latest")
            if not lt["features_job"]:
                raise Escalation("No parcel feature run exists. An analyst must confirm the area of interest and run feature extraction first.")
            crop_models = [m for m in lt["approved_models"] if m["task"] == "crop_type"]
            if not crop_models:
                raise Escalation("No approved crop-type model. Train a model in AI Model Studio and have it approved before running agents.")
            model_ids = {m["task"]: m["id"] for m in lt["approved_models"]}
            pj = lt["predict_job"]
            fresh = pj and pj["models"] == model_ids
            if not fresh or opts.get("refresh_predictions"):
                r = run.call("orchestrator", "pipeline.run_predictions", {"features_job_id": lt["features_job"]["id"], "model_ids": model_ids})
                predict_job_id = r["job_id"]
            else:
                predict_job_id = pj["id"]
                run.step("orchestrator", "summary", "Predictions are current", out={"predict_job_id": predict_job_id})
            vr = lt["verification_run"]
            if not lt["dcs_datasets"]:
                raise Escalation("No DCS dataset is assigned to the DCS role. Assign one on the Data page.")
            if not vr or vr["predict_job_id"] != predict_job_id or opts.get("refresh_verification"):
                r = run.call("orchestrator", "pipeline.run_verification", {"predict_job_id": predict_job_id, "dcs_dataset_id": lt["dcs_datasets"][0]})
                verification_run_id = r["run_id"]
            else:
                verification_run_id = vr["id"]
                run.step("orchestrator", "summary", "Verification is current", out={"verification_run_id": verification_run_id})
            out.update({"features_job_id": lt["features_job"]["id"], "predict_job_id": predict_job_id, "verification_run_id": verification_run_id,
                        "model_ids": model_ids})
            st["done"].append("orchestrator"); run.save()
        # 2 · Crop Intelligence --------------------------------------------------------------------------
        if "crop_intelligence" not in st["done"]:
            _route(run, "crop_intelligence", "Summarise FasalFusion and FasalHealth outputs with evidence.")
            s = run.call("crop_intelligence", "intelligence.prediction_summary", {"predict_job_id": out["predict_job_id"]})
            w = run.call("crop_intelligence", "intelligence.weather_summary", {"features_job_id": out["features_job_id"]})
            txt = crop_summary_text(s, w)
            run.step("crop_intelligence", "summary", "Crop intelligence summary (English and Marathi)", out=txt, evidence=s["evidence"] + w["evidence"])
            out["crop"] = {"summary": s, "weather": w, "text": txt}
            st["done"].append("crop_intelligence"); run.save()
        # 3 · DCS Reconciliation -------------------------------------------------------------------------
        if "dcs_reconciliation" not in st["done"]:
            _route(run, "dcs_reconciliation", "Organise discrepancy evidence into cases.")
            c = run.call("dcs_reconciliation", "verification.case_summary", {"verification_run_id": out["verification_run_id"]})
            ev = run.call("dcs_reconciliation", "verification.case_evidence", {"verification_run_id": out["verification_run_id"], "limit": 40})
            txt = case_summary_text(c)
            run.step("dcs_reconciliation", "summary", "Reconciliation summary", out=txt, evidence=c["evidence"])
            out["cases"] = {"summary": c, "priority": ev["cases"][:40], "text": txt}
            st["done"].append("dcs_reconciliation"); run.save()
        # 4 · Field Investigation (human approval) -----------------------------------------------------------
        if "field_investigation" not in st["done"]:
            if not out.get("worklist_approval_id"):
                _route(run, "field_investigation", "Prepare the field worklist for District Officer approval.")
                wl = run.call("field_investigation", "field.worklist_draft",
                              {"verification_run_id": out["verification_run_id"], "max_parcels": int(opts.get("max_parcels", 25))})
                out["worklist"] = wl
                if not wl["items"]:
                    run.step("field_investigation", "summary", "No parcels need field verification", out={"count": 0})
                    st["done"].append("field_investigation"); run.save()
                else:
                    a = run.call("field_investigation", "governance.request_approval",
                                 {"kind": "worklist", "title": f"Field worklist — {wl['count']} parcels",
                                  "subject": {"case_ids": [i["case_id"] for i in wl["items"]], "count": wl["count"], "criteria": wl["criteria"]}})
                    out["worklist_approval_id"] = a["approval_id"]
                    db.execute("UPDATE project_cases SET status='in_worklist', updated_at=:t WHERE id IN (" +
                               ",".join(f"'{i['case_id']}'" for i in wl["items"]) + ")", {"t": now_iso()})
                    run.step("supervisor", "approval", "Waiting for District Officer approval of the worklist",
                             out={"approval_id": a["approval_id"], "required_roles": APPROVER_ROLES}, status="waiting")
                    run.save(status="waiting_approval", current_agent="field_investigation")
                    return
            ap = db.one("SELECT * FROM project_approvals WHERE id=:id", {"id": out["worklist_approval_id"]})
            if ap["status"] == "pending":
                run.save(status="waiting_approval"); return
            ids = loads(ap["subject"], {}).get("case_ids", [])
            if ap["status"] == "approved":
                if ids:
                    db.execute("UPDATE project_cases SET status='field_assigned', updated_at=:t WHERE id IN (" + ",".join(f"'{i}'" for i in ids) + ")", {"t": now_iso()})
                run.step("field_investigation", "summary", f"Worklist approved — {len(ids)} parcels assigned for field verification",
                         out={"approval_id": ap["id"], "decided_by": ap["decided_by"], "comment": ap["comment"]}, evidence=[f"approval:{ap['id']}"])
            else:
                if ids:
                    db.execute("UPDATE project_cases SET status='open', updated_at=:t WHERE id IN (" + ",".join(f"'{i}'" for i in ids) + ")", {"t": now_iso()})
                run.step("field_investigation", "summary", "Worklist rejected — no field assignments made",
                         out={"approval_id": ap["id"], "decided_by": ap["decided_by"], "comment": ap["comment"]}, evidence=[f"approval:{ap['id']}"])
            out["worklist_decision"] = ap["status"]
            st["done"].append("field_investigation"); run.save(status="running")
        # 5 · Reporting --------------------------------------------------------------------------------------
        if "reporting" not in st["done"]:
            _route(run, "reporting", "Prepare detailed report drafts from approved data.")
            rep = run.call("reporting", "report.build_draft")
            run.call("reporting", "governance.request_approval", {"kind": "report", "title": rep["title"], "subject": {"report_id": rep["report_id"]}})
            out["report_id"] = rep["report_id"]
            st["done"].append("reporting"); run.save()
        run.step("supervisor", "summary", "Run complete", out={"agents": st["done"], "report_id": out.get("report_id"),
                                                               "worklist": out.get("worklist_decision")})
        run.save(status="succeeded", current_agent=None, finished_at=now_iso())
        audit.record("agent.run_finished", "agents", actor_email="agent:fasalagent", entity_type="agent_run", entity_id=rid, detail={"status": "succeeded"})
    except (Escalation, ToolDenied) as e:
        if run:
            run.step("supervisor", "error", "Escalated to a person", out={"message": str(e)}, status="failed", error=str(e))
            run.save(status="failed", error=str(e), finished_at=now_iso())
            audit.record("agent.run_escalated", "agents", actor_email="agent:fasalagent", entity_type="agent_run", entity_id=rid, detail={"error": str(e)})
    except Exception as e:                                                  # noqa: BLE001
        traceback.print_exc()
        if run:
            run.step("supervisor", "error", "Unexpected failure", status="failed", error=str(e)[:500])
            run.save(status="failed", error=str(e)[:500], finished_at=now_iso())


def recover_interrupted() -> None:
    for r in db.all("SELECT id FROM project_agent_runs WHERE status IN ('queued','running')"):
        db.execute("UPDATE project_agent_runs SET status='failed', error='Interrupted by a server restart.', finished_at=:t WHERE id=:id", {"t": now_iso(), "id": r["id"]})


# ================================================================================================ reports
def _report_dir(project: dict, rid: str) -> Path:
    d = G.ws_dir(project["workspace_id"]) / "reports" / rid
    d.mkdir(parents=True, exist_ok=True)
    return d


def build_report(run: Run) -> dict:
    p = run.project; out = run.state["outputs"]
    rid = new_id("rpt")
    d = _report_dir(p, rid)
    crop = out.get("crop") or {}; cases = out.get("cases") or {}; wl = out.get("worklist") or {}
    vrun = db.one("SELECT * FROM project_verification_runs WHERE id=:id", {"id": out["verification_run_id"]})
    all_cases = db.all("SELECT * FROM project_cases WHERE run_id=:r ORDER BY priority DESC", {"r": vrun["id"]})
    models = [db.one("SELECT * FROM project_models WHERE id=:id", {"id": mid}) for mid in (out.get("model_ids") or {}).values()]
    ds = {r["role"]: r for r in db.all("SELECT * FROM geo_datasets WHERE project_id=:p AND role IS NOT NULL AND status='ready'", {"p": p["id"]})}
    # CSV: cases
    import csv
    with open(d / "verification_cases.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["parcel_id", "survey_no", "village", "dcs_id", "outcome", "status", "declared_crop", "estimated_crop", "confidence", "valid_fraction", "reasons"])
        for c in all_cases:
            e = loads(c["evidence"], {})
            w.writerow([c["parcel_id"], e.get("survey_no"), e.get("village"), c["dcs_id"], c["outcome"], c["status"], e.get("declared_crop"),
                        e.get("estimated_crop"), e.get("confidence"), e.get("valid_fraction"), " | ".join(loads(c["reasons"], []))])
    # CSV: village / crop area summary
    agg = defaultdict(lambda: {"parcels": 0, "area": 0.0})
    for c in all_cases:
        e = loads(c["evidence"], {})
        if e.get("estimated_crop"):
            k = (e.get("village") or "—", e["estimated_crop"]); agg[k]["parcels"] += 1; agg[k]["area"] += e.get("parcel_area_ha") or 0
    with open(d / "crop_area_by_village.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f); w.writerow(["village", "estimated_crop", "parcels", "area_ha"])
        for (v, c), x in sorted(agg.items()):
            w.writerow([v, c, x["parcels"], round(x["area"], 2)])
    if wl.get("items"):
        with open(d / "field_worklist.csv", "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f); w.writerow(["visit", "parcel_id", "survey_no", "village", "outcome", "longitude", "latitude", "reasons", "instructions"])
            for it in wl["items"]:
                w.writerow([it["visit"], it["parcel_id"], it.get("survey_no"), it.get("village"), it["outcome"], it.get("lon"), it.get("lat"),
                            " | ".join(it["reasons"]), " | ".join(it["instructions"])])
    html_doc = _report_html(p, run, crop, cases, wl, vrun, all_cases, models, ds)
    (d / "report.html").write_text(html_doc, encoding="utf-8")
    files = [{"file": n, "label": l, "size_bytes": (d / n).stat().st_size, "sha256": G._sha256(str(d / n))}
             for n, l in (("report.html", "Detailed report (HTML — print or save as PDF)"), ("verification_cases.csv", "All verification outcomes (CSV)"),
                          ("crop_area_by_village.csv", "Estimated crop area by village (CSV)"), ("field_worklist.csv", "Field worklist (CSV)"))
             if (d / n).exists()]
    title = f"Crop verification report — {p['name']} — {now_iso()[:10]}"
    db.insert("project_reports", {"id": rid, "project_id": p["id"], "run_id": run.id, "kind": "verification", "title": title, "status": "draft",
                                  "files": dumps(files), "summary": dumps(G._jsonable({"outcomes": (cases.get("summary") or {}).get("outcomes"),
                                                                                      "crops": (crop.get("summary") or {}).get("crops")})),
                                  "created_by": "agent:reporting", "created_at": now_iso()})
    return {"report_id": rid, "title": title, "files": [f["file"] for f in files], "evidence": [f"report:{rid}"] + [f"sha256:{f['sha256'][:16]}" for f in files]}


def _esc(x) -> str:
    return html.escape("" if x is None else str(x))


def _report_html(p, run, crop, cases, wl, vrun, all_cases, models, ds) -> str:
    s = crop.get("summary") or {}; w = crop.get("weather") or {}; cs = cases.get("summary") or {}
    oc = cs.get("outcomes") or {}
    tot = sum(oc.values()) or 1
    steps = db.all("SELECT seq, agent, kind, tool, title, status, output_sha256, finished_at FROM project_agent_steps WHERE run_id=:r ORDER BY seq", {"r": run.id})
    synth = [r for r in ds.values() if loads(r["meta"], {}).get("synthetic")]
    rows_crop = "".join(f"<tr><td>{_esc(c['crop'])}</td><td class=n>{c['parcels']}</td><td class=n>{c['area_ha']:.2f}</td><td class=n>{c['mean_confidence']:.2f}</td></tr>" for c in s.get("crops", []))
    rows_out = "".join(f"<tr><td>{_esc(k.replace('_', ' ').capitalize())}</td><td class=n>{v}</td><td class=n>{100 * v / tot:.1f} %</td></tr>" for k, v in sorted(oc.items(), key=lambda kv: -kv[1]))
    rows_pairs = "".join(f"<tr><td>{_esc(x['declared'])}</td><td>{_esc(x['estimated'])}</td><td class=n>{x['count']}</td></tr>" for x in cs.get("top_pairs", []))
    rows_reasons = "".join(f"<tr><td>{_esc(k)}</td><td class=n>{v}</td></tr>" for k, v in (cs.get("reasons") or {}).items())
    rows_wl = "".join(f"<tr><td class=n>{it['visit']}</td><td>{_esc(it['parcel_id'])}</td><td>{_esc(it.get('survey_no'))}</td><td>{_esc(it['outcome'])}</td>"
                      f"<td>{_esc('; '.join(it['reasons']))}</td><td>{_esc(' '.join(it['instructions'][:2]))}</td></tr>" for it in (wl.get("items") or []))
    disc = [c for c in all_cases if c["outcome"] == "discrepancy"][:150]
    rows_disc = "".join(f"<tr><td>{_esc(c['parcel_id'])}</td><td>{_esc(loads(c['evidence'], {}).get('declared_crop'))}</td><td>{_esc(loads(c['evidence'], {}).get('estimated_crop'))}</td>"
                        f"<td class=n>{_esc(loads(c['evidence'], {}).get('confidence'))}</td><td>{_esc('; '.join(loads(c['reasons'], [])))}</td><td>{_esc(c['status'])}</td></tr>" for c in disc)
    mrows = ""
    for m in models:
        if not m:
            continue
        mt = loads(m["metrics"], {}); tr = loads(m["training"], {})
        mrows += (f"<tr><td>{_esc(m['name'])}</td><td>{_esc(m['algorithm'])}</td><td class=n>{m['version']}</td><td>{_esc(m['status'])}</td>"
                  f"<td class=n>{mt.get('accuracy', 0):.3f}</td><td class=n>{mt.get('macro_f1', 0):.3f}</td><td class=n>{mt.get('kappa', 0):.3f}</td>"
                  f"<td class=n>{tr.get('used', '')}</td><td><code>{_esc((m['sha256'] or '')[:16])}…</code></td></tr>")
    ind = w.get("indicators") or {}
    rain = "".join(f"<tr><td>{_esc(k)}</td><td class=n>{v}</td></tr>" for k, v in (w.get("monthly_rain_mm") or {}).items())
    hs = (s.get("health") or {})
    health_rows = "".join(f"<tr><td>Vigour: {_esc(k)}</td><td class=n>{v}</td></tr>" for k, v in (hs.get("vigour") or {}).items()) + \
        "".join(f"<tr><td>Water stress (NDMI): {_esc(k)}</td><td class=n>{v}</td></tr>" for k, v in (hs.get("water_stress") or {}).items())
    ds_rows = "".join(f"<tr><td>{_esc(k)}</td><td>{_esc(r['name'])}</td><td>{_esc(r['kind_label'])}</td><td>{'SYNTHETIC' if loads(r['meta'], {}).get('synthetic') else 'Derived' if loads(r['meta'], {}).get('derived_hint') or r.get('origin') == 'derived' else 'Uploaded'}</td><td><code>{_esc((r['sha256'] or '')[:16])}</code></td></tr>" for k, r in ds.items())
    audit_rows = "".join(f"<tr><td class=n>{st['seq']}</td><td>{_esc(AGENTS.get(st['agent'], {}).get('label', st['agent']))}</td><td>{_esc(st['title'])}</td><td>{_esc(st['tool'] or '')}</td><td>{_esc(st['status'])}</td><td><code>{_esc((st['output_sha256'] or '')[:12])}</code></td></tr>" for st in steps)
    banner = ("<div class=warn><b>Test data.</b> This report uses SYNTHETIC records (" + ", ".join(_esc(r["name"]) for r in synth) +
              "). It demonstrates the workflow and must not be used for decisions.</div>") if synth else ""
    th = loads(vrun["thresholds"], {})
    return f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>{_esc(p['name'])} — verification report</title>
<style>
body{{font:13px/1.5 -apple-system,Segoe UI,Inter,Arial,sans-serif;color:#172538;margin:0;background:#F5F7FA}}
.page{{max-width:1000px;margin:24px auto;background:#fff;padding:40px 48px;border:1px solid #E3E9F0;border-radius:10px}}
h1{{font-size:24px;margin:0 0 4px;color:#142B4A}} h2{{font-size:16px;color:#142B4A;border-bottom:2px solid #EAF1FA;padding-bottom:4px;margin-top:28px}}
.meta{{color:#68778A;font-size:12px}} table{{border-collapse:collapse;width:100%;margin:8px 0 4px}} th,td{{border-bottom:1px solid #E3E9F0;padding:5px 8px;text-align:left;vertical-align:top}}
th{{background:#F5F7FA;font-weight:600;font-size:12px;color:#203F66}} td.n{{text-align:right;font-variant-numeric:tabular-nums}}
.kpis{{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:14px 0}} .kpi{{border:1px solid #E3E9F0;border-radius:8px;padding:10px 12px}}
.kpi b{{display:block;font-size:20px;color:#142B4A}} .warn{{background:#FFF6E6;border:1px solid #F0D3A1;padding:10px 12px;border-radius:8px;margin:12px 0}}
.note{{background:#EAF1FA;padding:10px 12px;border-radius:8px}} code{{font-size:11px;color:#68778A}} .mr{{font-family:'Noto Sans Devanagari',Mangal,sans-serif}}
@media print{{body{{background:#fff}} .page{{border:0;margin:0;padding:0}}}}
</style></head><body><div class=page>
<h1>Crop verification report</h1>
<div class=meta>{_esc(p['name'])} · generated {now_iso()[:16].replace('T', ' ')} UTC by the Reporting Agent · run {_esc(run.id)} · <b>DRAFT — requires approval</b></div>
{banner}
<div class=kpis><div class=kpi><b>{s.get('parcels', 0)}</b>parcels analysed</div><div class=kpi><b>{crop.get('text', {}).get('total_area_ha', 0):.1f} ha</b>estimated cropped / fallow area</div>
<div class=kpi><b>{oc.get('match', 0)}</b>declarations match</div><div class=kpi><b>{oc.get('discrepancy', 0)}</b>need field verification</div></div>
<h2>1. Summary</h2><p>{_esc(crop.get('text', {}).get('en'))}</p><p>{_esc(cases.get('text', {}).get('en'))}</p>
<p class=mr lang=mr>{_esc(crop.get('text', {}).get('mr'))} {_esc(cases.get('text', {}).get('mr'))}</p>
<h2>2. Data used and provenance</h2><table><tr><th>Role</th><th>Dataset</th><th>Content</th><th>Origin</th><th>SHA-256</th></tr>{ds_rows}</table>
<h2>3. Models (FasalFusion)</h2><table><tr><th>Model</th><th>Algorithm</th><th>Ver.</th><th>Status</th><th>CV accuracy</th><th>Macro F1</th><th>κ</th><th>Labels</th><th>Checksum</th></tr>{mrows}</table>
<p class=meta>Validation: {_esc((loads(models[0]['metrics'], {}) if models and models[0] else {}).get('cv', ''))}. Estimates below the confidence threshold ({th.get('min_confidence', 0.6)}) are reported as inconclusive.</p>
<h2>4. Estimated crop area</h2><table><tr><th>Estimated crop</th><th>Parcels</th><th>Area (ha)</th><th>Mean confidence</th></tr>{rows_crop}</table>
<h2>5. Crop health (FasalHealth) and weather</h2><table><tr><th>Indicator</th><th>Parcels</th></tr>{health_rows}</table>
<p>Weather {_esc(w.get('period') or '')} ({_esc(w.get('source') or 'no weather data')}): total rain {ind.get('rain_total_mm', '—')} mm; last 30 days {ind.get('rain_last30_mm', '—')} mm; longest dry spell in the last 60 days {ind.get('longest_dry_spell_last60_days', '—')} days; mean root-zone wetness (last 30 days) {ind.get('root_zone_wetness_last30', '—')}.
A drought classification is <b>not</b> given because no long-term rainfall normal was supplied.</p>
{f'<table><tr><th>Month</th><th>Rain (mm)</th></tr>{rain}</table>' if rain else ''}
<h2>6. DCS verification outcomes</h2><table><tr><th>Outcome</th><th>Declarations</th><th>Share</th></tr>{rows_out}</table>
<table><tr><th>Reason</th><th>Count</th></tr>{rows_reasons}</table>
<table><tr><th>Declared</th><th>Estimated</th><th>Parcels</th></tr>{rows_pairs}</table>
<p class=note>A discrepancy means the declaration and the satellite estimate differ, so the parcel needs field verification. It is not a finding that a record is incorrect, and nothing in this report changes any DCS record.</p>
<h2>7. Field worklist</h2><p>Status: <b>{_esc(run.state['outputs'].get('worklist_decision') or ('pending approval' if wl.get('items') else 'no parcels'))}</b>. {_esc(wl.get('criteria') or '')} Visiting order follows a nearest-neighbour route.</p>
<table><tr><th>#</th><th>Parcel</th><th>Survey no.</th><th>Outcome</th><th>Reasons</th><th>Instructions</th></tr>{rows_wl}</table>
<h2>8. Discrepancies (top {len(disc)} by priority)</h2><table><tr><th>Parcel</th><th>Declared</th><th>Estimated</th><th>Conf.</th><th>Reasons</th><th>Status</th></tr>{rows_disc}</table>
<h2>9. Method and limitations</h2><ul>
<li>Parcel features: Sentinel-2 L2A reflectance (scale from file metadata), indices NDVI, NDRE, NDMI, NDWI, BSI, EVI; Sentinel-1 VV/VH backscatter in dB, VH/VV ratio and RVI; cloud/shadow masked with SCL.</li>
<li>Crop estimates come from the approved model versions listed above. Agents did not classify imagery, compute indices or create scores; they summarised stored outputs.</li>
<li>Single-date imagery limits crop discrimination; a season time series is recommended. Optical indicators are marked unavailable where cloud or data limits apply.</li>
<li>Thresholds: minimum confidence {th.get('min_confidence')}, minimum valid pixels {th.get('min_valid_fraction')}, area tolerance {th.get('area_tolerance')}, minimum parcel area {th.get('min_area_ha')} ha.</li></ul>
<h2>10. Agent execution trace (audit)</h2><table><tr><th>#</th><th>Agent</th><th>Step</th><th>Tool</th><th>Status</th><th>Output hash</th></tr>{audit_rows}</table>
<p class=meta>Every tool call is also recorded in the platform's tamper-evident audit log. Human authority: the District Agriculture Officer approves worklists and records case outcomes; the Talathi records field observations.</p>
</div></body></html>"""
