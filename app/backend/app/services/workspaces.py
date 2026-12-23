"""Named dashboard workspaces, saved layouts, previous-version restore and role-default templates."""
from __future__ import annotations

from ..db import db, dumps, loads
from ..util import new_id, now_iso


def _item(type_, x, y, w, h, **config):
    return {"i": new_id("w")[:14], "type": type_, "x": x, "y": y, "w": w, "h": h, "minimized": False, "hidden": False, "config": config}


def command_centre_layout() -> list:
    L = [_item("kpi_total_parcels", 0, 0, 2, 2), _item("kpi_survey_coverage", 2, 0, 2, 2), _item("kpi_discrepancies", 4, 0, 2, 2),
         _item("kpi_pending", 6, 0, 2, 2), _item("kpi_verified", 8, 0, 2, 2), _item("kpi_inconclusive", 10, 0, 2, 2),
         _item("geo_mini_map", 0, 2, 7, 6), _item("crop_distribution", 7, 2, 5, 3), _item("ops_verification_progress", 7, 5, 5, 3),
         _item("ops_recent_cases", 0, 8, 7, 5), _item("sat_observation_timeline", 7, 8, 5, 5),
         _item("ops_approval_queue", 0, 13, 4, 4), _item("ops_field_assignments", 4, 13, 4, 4), _item("ai_agent_activity", 8, 13, 4, 4),
         _item("sys_pipeline_health", 0, 17, 6, 4), _item("crop_confidence_distribution", 6, 17, 6, 4)]
    return L


def field_layout() -> list:
    return [_item("kpi_pending", 0, 0, 3, 2), _item("ops_field_assignments", 3, 0, 5, 3), _item("kpi_discrepancies", 8, 0, 4, 2),
            _item("geo_mini_map", 0, 3, 8, 6), _item("ops_pending_cases", 8, 2, 4, 7)]


def ml_layout() -> list:
    return [_item("ai
    _model_performance", 0, 0, 4, 3), _item("crop_confidence_distribution", 4, 0, 8, 3), _item("sat_data_quality", 0, 3, 4, 3),
            _item("sat_s1_coverage", 4, 3, 4, 3), _item("sat_s2_coverage", 8, 3, 4, 3), _item("ai_processing_queue", 0, 6, 4, 3),
            _item("ai_agent_status", 4, 6, 3, 3), _item("ai_prediction_confidence", 7, 6, 5, 3), _item("crop_growth_trends", 0, 9, 6, 3)]


def audit_layout() -> list:
    return [_item("kpi_verified", 0, 0, 3, 2), _item("kpi_discrepancies", 3, 0, 3, 2), _item("kpi_pending", 6, 0, 3, 2), _item("kpi_not_assessable", 9, 0, 3, 2),
            _item("rep_district_performance", 0, 2, 7, 3), _item("rep_historical_trends", 7, 2, 5, 3), _item("ops_case_resolution", 0, 5, 6, 3),
            _item("geo_discrepancy_heatmap", 6, 5, 6, 4), _item("ai_model_performance", 0, 8, 4, 3)]


ROLE_TEMPLATES = {
    "state_admin": ("State command centre", command_centre_layout),
    "district_officer": ("District operations", command_centre_layout),
    "talathi": ("Field verification", field_layout),
    "auditor": ("Audit overview", audit_layout),
    "ml_lead": ("Model & data quality", ml_layout),
    "product_owner": ("Product overview", command_centre_layout),
}


def seed_templates() -> None:
    for role, (name, fn) in ROLE_TEMPLATES.items():
        db.insert("dashboard_templates", {"id": f"tpl_{role}", "name": name, "role_id": role, "layout": dumps(fn()), "is_role_default": 1,
                                          "created_by": None, "created_at": now_iso()})


def role_default_layout(principal) -> list:
    for r in principal.roles:
        t = db.one("SELECT layout FROM dashboard_templates WHERE role_id=:r AND is_role_default=1", {"r": r})
        if t:
            return _fresh_ids(loads(t["layout"]))
    return _fresh_ids(command_centre_layout())


def _fresh_ids(layout: list) -> list:
    for it in layout:
        it["i"] = new_id("w")[:14]
    return layout


def ensure_workspace(principal, template_id: str | None = None) -> str:
    ws = db.one("SELECT id FROM user_workspaces WHERE user_id=:u ORDER BY is_default DESC, position LIMIT 1", {"u": principal.id})
    if ws:
        return ws["id"]
    layout = None
    name = "My dashboard"
    if template_id:
        t = db.one("SELECT name, layout FROM dashboard_templates WHERE id=:id", {"id": template_id})
        if t:
            layout, name = _fresh_ids(loads(t["layout"])), t["name"]
    if layout is None:
        layout = role_default_layout(principal)
        for r in principal.roles:
            if r in ROLE_TEMPLATES:
                name = ROLE_TEMPLATES[r][0]
                break
    return create_workspace(principal.id, name, layout, is_default=True)


def create_workspace(user_id: str, name: str, layout: list, is_default: bool = False) -> str:
    wid = new_id("ws")
    pos = (db.scalar("SELECT COALESCE(MAX(position),-1) AS m FROM user_workspaces WHERE user_id=:u", {"u": user_id}) or 0) + 1
    t = now_iso()
    db.insert("user_workspaces", {"id": wid, "user_id": user_id, "name": name, "position": pos, "is_default": 1 if is_default else 0, "created_at": t, "updated_at": t})
    db.insert("widget_layouts", {"workspace_id": wid, "layout": dumps(layout), "previous_layout": None, "version": 1, "updated_at": t})
    return wid
