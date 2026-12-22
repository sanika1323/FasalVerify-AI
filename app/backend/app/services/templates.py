"""Project templates: the configuration that makes the platform behave differently per project.

Nothing in the generic platform knows about crops. A template declares:
  * dataset roles the project expects (required / optional) and how to recognise candidates,
  * workflow stages, their order, dependencies and completion checks,
  * the modules (map layers, models, intelligence views, agents, reports) the project uses.
Each new project gets a copy of its template's configuration, so later template changes never alter an
existing project silently. Completion checks are evaluated by `platform.project_status` against real data.
"""
from __future__ import annotations

import copy

CATEGORIES = [
    {"key": "agriculture", "label": "Agriculture", "icon": "sprout"},
    {"key": "environment", "label": "Environmental Monitoring", "icon": "trees"},
    {"key": "infrastructure", "label": "Infrastructure Intelligence", "icon": "building"},
    {"key": "disaster", "label": "Disaster Management", "icon": "siren"},
    {"key": "lulc", "label": "Land Use and Land Cover", "icon": "layers"},
    {"key": "urban", "label": "Urban Planning", "icon": "map"},
    {"key": "custom", "label": "Custom Geospatial Analysis", "icon": "compass"},
]

# --------------------------------------------------------------------------------------- reusable stage blocks
# Check types understood by platform.project_status:
#   project                         – always met
#   roles      {roles:[...]}        – a ready dataset is assigned to each role
#   any_ready  {category?}          – at least one ready dataset (optionally of a category)
#   aoi_confirmed                   – a confirmed area of interest exists
#   job        {kind}               – a succeeded processing job of that kind exists
#   model      {task, approved?}    – a trained (or approved) model for the task exists
#   verification                    – a verification run exists
#   agent_run  {status?}            – an agent run exists (optionally finished)
#   report                          – a report draft exists
def _stage(key, label, module, description, checks=None, depends=None, guidance="", action=None, planned=False):
    return {"key": key, "label": label, "module": module, "description": description, "checks": checks or [],
            "depends_on": depends or [], "guidance": guidance, "action": action, "planned": planned}


FASALVERIFY = {
    "key": "fasalverify_crop",
    "label": "FasalVerify AI — crop verification",
    "category": "agriculture",
    "summary": "Parcel-level crop, sown-status and growth-stage estimation from Sentinel-1/2, reconciled with DCS records "
               "through a supervised agent workflow with human approval.",
    "dataset_roles": [
        {"key": "optical", "label": "Optical imagery (Sentinel-2 L2A)", "required": True, "category": "raster",
         "hint": "A multiband Sentinel-2 stack, or the band files to stack (B02–B12).", "match": {"bands_like": ["B04", "B08"], "min_bands": 4}},
        {"key": "sar", "label": "Radar imagery (Sentinel-1 VV/VH)", "required": False, "category": "raster",
         "hint": "VV and VH backscatter (RTC, linear or dB).", "match": {"names_like": ["vv", "vh"]}},
        {"key": "parcels", "label": "Parcel boundaries", "required": True, "category": "vector",
         "hint": "Polygons with a parcel identifier (e.g. parcel_id).", "match": {"columns_like": ["parcel_id", "survey"]}},
        {"key": "dcs", "label": "DCS crop declarations", "required": True, "category": "table",
         "hint": "One row per parcel and season with the declared crop.", "match": {"columns_like": ["declared_crop", "dcs"]}},
        {"key": "labels", "label": "Field observations (training labels)", "required": True, "category": "table",
         "hint": "Geotagged Talathi observations with the observed crop.", "match": {"columns_like": ["observed_crop", "observation"]}},
        {"key": "weather", "label": "Weather / rainfall", "required": False, "category": "table",
         "hint": "Daily weather, e.g. NASA POWER (PRECTOTCORR, T2M).", "match": {"columns_like": ["PRECTOTCORR", "T2M", "rain"]}},
        {"key": "soil", "label": "Soil properties", "required": False, "category": "raster",
         "hint": "Clay, sand, organic carbon, pH rasters.", "match": {"names_like": ["clay", "sand", "soil", "organic"]}},
    ],
    "stages": [
        _stage("setup", "Workspace setup", "overview", "Project, study area and season.", [{"type": "project"}],
               guidance="The project is created. Next, bring in the satellite scenes and records."),
        _stage("acquisition", "Data acquisition", "data", "Upload Sentinel-2, Sentinel-1, parcels, DCS, observations and weather.",
               [{"type": "any_ready"}], ["setup"], "Drop the scene folders and the parcel, DCS and observation files on the Data page.",
               action={"label": "Upload data", "to": "data"}),
        _stage("validation", "Dataset validation", "data", "Assign each dataset to its role and pass the checks.",
               [{"type": "roles", "roles": ["optical", "parcels", "dcs", "labels"]}], ["acquisition"],
               "Every required role needs a validated dataset. Band files can be stacked into one scene.",
               action={"label": "Review readiness", "to": "data"}),
        _stage("preprocessing", "Geospatial preprocessing", "map", "Confirm the area of interest; clip and align rasters.",
               [{"type": "aoi_confirmed"}], ["validation"],
               "Draw or upload the area to analyse — or use the whole scene extent — and confirm it.",
               action={"label": "Open map", "to": "map"}),
        _stage("features", "Feature engineering", "processing", "Parcel-level features: S2 bands and indices, S1 backscatter, weather.",
               [{"type": "job", "kind": "parcel_features"}], ["preprocessing"],
               "Compute zonal statistics per parcel inside the confirmed area.",
               action={"label": "Run feature extraction", "to": "processing"}),
        _stage("model", "AI model development", "models", "Train and approve FasalFusion models (Random Forest).",
               [{"type": "model", "task": "crop_type", "approved": True}], ["features"],
               "Train on field observations, review cross-validation and approve a version.",
               action={"label": "Open Model Studio", "to": "models"}),
        _stage("crop_intelligence", "Crop intelligence", "intelligence", "Predicted crop, sown status, growth stage and health per parcel.",
               [{"type": "job", "kind": "predict"}], ["model"], "Run the approved model over every parcel.",
               action={"label": "Run predictions", "to": "intelligence"}),
        _stage("verification", "Crop verification", "intelligence", "Compare estimates with DCS declarations (FasalVerify).",
               [{"type": "verification"}], ["crop_intelligence"],
               "Outcomes are Match, Discrepancy, Inconclusive or Not assessable — never a finding of wrongdoing.",
               action={"label": "Run verification", "to": "intelligence"}),
        _stage("yield", "Yield estimation", "intelligence", "Planned for Phase 2 (YES-TECH); not part of this MVP.", planned=True,
               depends=["verification"]),
        _stage("agents", "Agentic AI", "agents", "Supervisor coordinates the specialist agents; officers approve worklists.",
               [{"type": "agent_run", "status": "succeeded"}], ["verification"],
               "Start a supervised run. Field worklists wait for District Officer approval.",
               action={"label": "Open Agentic AI", "to": "agents"}),
        _stage("reports", "Results and reports", "reports", "Village summaries, verification status and PDF/CSV drafts.",
               [{"type": "report"}], ["agents"], "Review and approve the drafts prepared by the Reporting Agent.",
               action={"label": "Open reports", "to": "reports"}),
    ],
    "modules": {
        "intelligence": ["crop_type", "sown_status", "growth_stage", "health", "verification"],
        "models": [
            {"task": "crop_type", "label": "Crop type (FasalFusion)", "label_role": "labels", "label_columns": ["observed_crop", "crop"]},
            {"task": "sown_status", "label": "Sown status (FasalFusion)", "label_role": "labels", "label_columns": ["sown_status", "sown"]},
            {"task": "growth_stage", "label": "Growth stage (FasalFusion)", "label_role": "labels", "label_columns": ["growth_stage", "stage"]},
        ],
        "agents": "fasalverify_supervisor",
        "map_layers": ["parcels", "predictions", "verification"],
    },
    "settings": {
        "crop_mapping": {},                     # DCS crop name → model class; filled from data on first verification
        "thresholds": {"min_confidence": 0.6, "min_valid_fraction": 0.6, "area_tolerance": 0.25, "min_area_ha": 0.2},
        "season": "Rabi 2026-27",
    },
}

GENERIC = {
    "key": "generic_geospatial",
    "label": "Generic geospatial analysis",
    "category": "custom",
    "summary": "Upload data, confirm an area, process rasters and vectors, and report the results.",
    "dataset_roles": [
        {"key": "primary_raster", "label": "Primary raster", "required": True, "category": "raster", "hint": "Imagery or any gridded data."},
        {"key": "boundaries", "label": "Boundaries / features", "required": False, "category": "vector", "hint": "Polygons for zonal statistics."},
        {"key": "tables", "label": "Tabular records", "required": False, "category": "table", "hint": "CSV or XLSX linked to features."},
    ],
    "stages": [
        _stage("setup", "Project setup", "overview", "Project and study area.", [{"type": "project"}]),
        _stage("data", "Data", "data", "Upload and validate datasets.", [{"type": "roles", "roles": ["primary_raster"]}], ["setup"],
               "Upload your data and assign the primary raster.", action={"label": "Upload data", "to": "data"}),
        _stage("aoi", "Area of interest", "map", "Confirm the area to process.", [{"type": "aoi_confirmed"}], ["data"],
               action={"label": "Open map", "to": "map"}),
        _stage("processing", "Processing", "processing", "Clip, align and compute indices or zonal statistics.",
               [{"type": "job", "kind": "aoi_processing"}], ["aoi"], action={"label": "Open processing", "to": "processing"}),
        _stage("results", "Results", "intelligence", "Inspect outputs on the map and in tables.", [{"type": "job", "kind": "aoi_processing"}],
               ["processing"]),
        _stage("reports", "Reports", "reports", "Export results.", [{"type": "report"}], ["results"], action={"label": "Open reports", "to": "reports"}),
    ],
    "modules": {"intelligence": ["processing_outputs"], "models": [], "agents": None, "map_layers": []},
    "settings": {},
}

LULC = copy.deepcopy(GENERIC)
LULC.update({"key": "lulc_classification", "label": "Land use / land cover classification", "category": "lulc",
             "summary": "Supervised classification of imagery from labelled training polygons or points."})
LULC["dataset_roles"] = [
    {"key": "primary_raster", "label": "Multispectral imagery", "required": True, "category": "raster", "hint": "Sentinel-2 or similar."},
    {"key": "boundaries", "label": "Segments or parcels", "required": True, "category": "vector", "hint": "Polygons to classify."},
    {"key": "labels", "label": "Training labels", "required": True, "category": "table", "hint": "Class per segment id."},
]
LULC["stages"] = [
    _stage("setup", "Project setup", "overview", "Project and study area.", [{"type": "project"}]),
    _stage("data", "Data", "data", "Imagery, segments and labels.", [{"type": "roles", "roles": ["primary_raster", "boundaries", "labels"]}], ["setup"],
           action={"label": "Upload data", "to": "data"}),
    _stage("aoi", "Area of interest", "map", "Confirm the area.", [{"type": "aoi_confirmed"}], ["data"], action={"label": "Open map", "to": "map"}),
    _stage("features", "Feature engineering", "processing", "Zonal statistics per segment.", [{"type": "job", "kind": "parcel_features"}], ["aoi"],
           action={"label": "Run features", "to": "processing"}),
    _stage("model", "Model", "models", "Train and approve a classifier.", [{"type": "model", "task": "land_cover", "approved": True}], ["features"],
           action={"label": "Open Model Studio", "to": "models"}),
    _stage("results", "Classification", "intelligence", "Predict classes per segment.", [{"type": "job", "kind": "predict"}], ["model"],
           action={"label": "Run predictions", "to": "intelligence"}),
    _stage("reports", "Reports", "reports", "Export.", [{"type": "report"}], ["results"], action={"label": "Open reports", "to": "reports"}),
]
LULC["modules"] = {"intelligence": ["land_cover"], "models": [{"task": "land_cover", "label": "Land cover", "label_role": "labels",
                                                               "label_columns": ["class", "label", "land_cover"]}],
                   "agents": None, "map_layers": ["parcels", "predictions"]}

TEMPLATES = {t["key"]: t for t in (FASALVERIFY, GENERIC, LULC)}
DEFAULT_FOR_CATEGORY = {"agriculture": "fasalverify_crop", "lulc": "lulc_classification"}


def templates_payload() -> dict:
    return {"categories": CATEGORIES,
            "templates": [{"key": t["key"], "label": t["label"], "category": t["category"], "summary": t["summary"],
                           "stages": [s["label"] for s in t["stages"]], "roles": [r["label"] for r in t["dataset_roles"]]}
                          for t in TEMPLATES.values()]}


def instantiate(key: str) -> tuple[dict, dict]:
    t = TEMPLATES[key]
    cfg = {k: copy.deepcopy(t[k]) for k in ("key", "label", "summary", "dataset_roles", "stages", "modules")}
    return cfg, copy.deepcopy(t.get("settings", {}))
