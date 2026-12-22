-- Geospatial data workflow: uploaded datasets, areas of interest, processing jobs.
ALTER TABLE workspaces ADD COLUMN study_region TEXT;
ALTER TABLE workspaces ADD COLUMN focus_lon REAL;
ALTER TABLE workspaces ADD COLUMN focus_lat REAL;

CREATE TABLE geo_datasets (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    filename TEXT NOT NULL,
    ext TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    sha256 TEXT,
    category TEXT NOT NULL,              -- raster | vector | table | evidence | unknown
    kind_label TEXT,                     -- what inspection found, in words
    status TEXT NOT NULL DEFAULT 'uploaded' CHECK (status IN ('uploaded','inspecting','ready','failed')),
    error TEXT,
    meta TEXT NOT NULL DEFAULT '{}',
    storage_path TEXT NOT NULL,
    created_by TEXT REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX ix_geo_datasets_ws ON geo_datasets(workspace_id, created_at);

CREATE TABLE aois (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    geometry TEXT NOT NULL,              -- GeoJSON, EPSG:4326
    source TEXT NOT NULL,                -- polygon | rectangle | upload
    source_dataset_id TEXT,
    area_m2 REAL NOT NULL,
    perimeter_m REAL,
    bbox TEXT NOT NULL,
    confirmed INTEGER NOT NULL DEFAULT 0,
    created_by TEXT REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX ix_aois_ws ON aois(workspace_id, created_at);

CREATE TABLE processing_jobs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    aoi_id TEXT NOT NULL,
    aoi_snapshot TEXT NOT NULL,          -- geometry used, kept even if the AOI is edited later
    config TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed','cancelled')),
    stage TEXT,
    progress REAL NOT NULL DEFAULT 0,
    stages TEXT NOT NULL DEFAULT '[]',
    logs TEXT NOT NULL DEFAULT '[]',
    outputs TEXT NOT NULL DEFAULT '[]',
    summary TEXT NOT NULL DEFAULT '{}',
    warnings TEXT NOT NULL DEFAULT '[]',
    error TEXT,
    cancel_requested INTEGER NOT NULL DEFAULT 0,
    created_by TEXT REFERENCES users(id),
    created_at TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT
);
CREATE INDEX ix_jobs_ws ON processing_jobs(workspace_id, created_at);

CREATE TABLE processing_presets (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    config TEXT NOT NULL,
    created_by TEXT REFERENCES users(id),
    created_at TEXT NOT NULL
);
