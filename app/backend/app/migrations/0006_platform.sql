-- Generic platform: projects inside workspaces, dataset roles and lineage, models, verification cases,
-- agent runs, project_approvals and project_reports. Every row below is tied to a project so projects never mix.
CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL,
    template TEXT NOT NULL,
    config TEXT NOT NULL DEFAULT '{}',          -- the project's workflow configuration (copied from its template)
    settings TEXT NOT NULL DEFAULT '{}',        -- crop mapping, thresholds and other project settings
    state TEXT NOT NULL DEFAULT '{}',           -- remembered workflow position
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
    created_by TEXT REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX ix_projects_ws ON projects(workspace_id, created_at);

ALTER TABLE geo_datasets ADD COLUMN project_id TEXT;
ALTER TABLE geo_datasets ADD COLUMN role TEXT;
ALTER TABLE geo_datasets ADD COLUMN origin TEXT NOT NULL DEFAULT 'upload';   -- upload | derived
ALTER TABLE geo_datasets ADD COLUMN derived_from TEXT NOT NULL DEFAULT '[]';
ALTER TABLE geo_datasets ADD COLUMN job_id TEXT;
ALTER TABLE aois ADD COLUMN project_id TEXT;
ALTER TABLE processing_jobs ADD COLUMN project_id TEXT;
ALTER TABLE processing_jobs ADD COLUMN kind TEXT NOT NULL DEFAULT 'aoi_processing';
ALTER TABLE processing_jobs ADD COLUMN label TEXT;
ALTER TABLE processing_presets ADD COLUMN project_id TEXT;
CREATE INDEX ix_geo_datasets_project ON geo_datasets(project_id, created_at);
CREATE INDEX ix_aois_project ON aois(project_id, created_at);
CREATE INDEX ix_jobs_project ON processing_jobs(project_id, created_at);

CREATE TABLE project_models (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    version INTEGER NOT NULL,
    task TEXT NOT NULL,                          -- e.g. crop_type, sown_status, growth_stage
    algorithm TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('trained','approved','rejected','retired')),
    label_column TEXT NOT NULL,
    classes TEXT NOT NULL DEFAULT '[]',
    features TEXT NOT NULL DEFAULT '[]',
    params TEXT NOT NULL DEFAULT '{}',
    metrics TEXT NOT NULL DEFAULT '{}',
    training TEXT NOT NULL DEFAULT '{}',         -- datasets, sample counts, warnings
    path TEXT NOT NULL,
    sha256 TEXT,
    job_id TEXT,
    created_by TEXT REFERENCES users(id),
    created_at TEXT NOT NULL,
    decided_by TEXT REFERENCES users(id),
    decided_at TEXT,
    decision_note TEXT
);
CREATE INDEX ix_pmodels_project ON project_models(project_id, task, version);

CREATE TABLE project_verification_runs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    job_id TEXT,
    model_ids TEXT NOT NULL DEFAULT '{}',
    datasets TEXT NOT NULL DEFAULT '{}',
    thresholds TEXT NOT NULL DEFAULT '{}',
    summary TEXT NOT NULL DEFAULT '{}',
    created_by TEXT REFERENCES users(id),
    created_at TEXT NOT NULL
);

CREATE TABLE project_cases (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    run_id TEXT NOT NULL REFERENCES project_verification_runs(id) ON DELETE CASCADE,
    parcel_id TEXT NOT NULL,
    dcs_id TEXT,
    outcome TEXT NOT NULL CHECK (outcome IN ('match','discrepancy','inconclusive','not_assessable')),
    reasons TEXT NOT NULL DEFAULT '[]',
    evidence TEXT NOT NULL DEFAULT '{}',
    confidence REAL,
    priority REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_worklist','field_assigned','observed','closed')),
    officer_outcome TEXT,
    officer_note TEXT,
    decided_by TEXT REFERENCES users(id),
    decided_at TEXT,
    updated_at TEXT NOT NULL
);
CREATE INDEX ix_pcases_run ON project_cases(run_id, outcome, priority);
CREATE INDEX ix_pcases_project ON project_cases(project_id, parcel_id);

CREATE TABLE project_agent_runs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    goal TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('queued','running','waiting_approval','succeeded','failed','cancelled')),
    current_agent TEXT,
    state TEXT NOT NULL DEFAULT '{}',
    error TEXT,
    started_by TEXT REFERENCES users(id),
    created_at TEXT NOT NULL,
    finished_at TEXT
);
CREATE INDEX ix_pagent_runs_project ON project_agent_runs(project_id, created_at);

CREATE TABLE project_agent_steps (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES project_agent_runs(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    agent TEXT NOT NULL,
    kind TEXT NOT NULL,                          -- route | tool | summary | approval | error
    tool TEXT,
    title TEXT NOT NULL,
    input TEXT NOT NULL DEFAULT '{}',
    output TEXT NOT NULL DEFAULT '{}',
    evidence TEXT NOT NULL DEFAULT '[]',
    output_sha256 TEXT,
    status TEXT NOT NULL,
    attempt INTEGER NOT NULL DEFAULT 1,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    duration_ms INTEGER,
    error TEXT
);
CREATE INDEX ix_pagent_steps_run ON project_agent_steps(run_id, seq);

CREATE TABLE project_approvals (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    run_id TEXT,
    kind TEXT NOT NULL,                          -- worklist | report | model
    title TEXT NOT NULL,
    subject TEXT NOT NULL DEFAULT '{}',
    required_roles TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected')),
    requested_by TEXT,
    requested_at TEXT NOT NULL,
    decided_by TEXT REFERENCES users(id),
    decided_at TEXT,
    comment TEXT
);
CREATE INDEX ix_papprovals_project ON project_approvals(project_id, status);

CREATE TABLE project_reports (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    run_id TEXT,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('draft','approved','rejected')),
    files TEXT NOT NULL DEFAULT '[]',
    summary TEXT NOT NULL DEFAULT '{}',
    created_by TEXT,
    created_at TEXT NOT NULL,
    approved_by TEXT REFERENCES users(id),
    approved_at TEXT
);
CREATE INDEX ix_preports_project ON project_reports(project_id, created_at);
