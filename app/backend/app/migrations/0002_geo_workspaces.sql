-- FasalVerify AI · 0002 · geography cache and project workspaces
-- Administrative areas are resolved on demand from the configured geography provider and cached
-- here with their provider-stable identifiers (e.g. osm:R1972). Nothing is pre-loaded.

CREATE TABLE administrative_areas (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  provider_ref TEXT NOT NULL,
  name TEXT NOT NULL,
  local_name TEXT,
  level TEXT NOT NULL,
  admin_level INTEGER,
  country_code TEXT,
  parent_id TEXT,
  parents TEXT NOT NULL DEFAULT '[]',
  bbox TEXT,
  center_lat REAL,
  center_lon REAL,
  geometry TEXT,
  fetched_at TEXT NOT NULL
);
CREATE INDEX ix_admin_areas_parent ON administrative_areas(parent_id);
CREATE INDEX ix_admin_areas_name ON administrative_areas(name);

CREATE TABLE workspaces (
  id TEXT PRIMARY KEY,
  organisation_id TEXT REFERENCES organisations(id),
  name TEXT NOT NULL,
  description TEXT,
  purpose TEXT,
  icon TEXT,
  scope_mode TEXT NOT NULL CHECK (scope_mode IN ('single','multi')),
  season_kind TEXT,
  season_year INTEGER,
  period_start TEXT,
  period_end TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  map_state TEXT NOT NULL DEFAULT '{}',
  preferences TEXT NOT NULL DEFAULT '{}',
  created_by TEXT REFERENCES users(id),
  updated_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE workspace_members (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','admin','gis_analyst','agri_officer','field_officer','data_analyst','auditor')),
  function TEXT,
  added_by TEXT,
  added_at TEXT NOT NULL,
  last_opened_at TEXT,
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX ix_workspace_members_user ON workspace_members(user_id);

CREATE TABLE workspace_geographies (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  area_id TEXT NOT NULL REFERENCES administrative_areas(id),
  added_by TEXT,
  added_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, area_id)
);
