-- FasalVerify AI — initial schema (portable SQLite / PostgreSQL subset).
-- Geometry is stored as GeoJSON text in Phase 1; PostGIS geometry columns and spatial
-- indexes are added by migrations/postgresql/0002_postgis.sql when running on PostGIS.
-- Timestamps are ISO-8601 UTC text. Booleans are INTEGER 0/1.

-- ============================================================ IDENTITY
CREATE TABLE organisations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  department TEXT,
  state_code TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE roles (
  id TEXT PRIMARY KEY,               -- e.g. state_admin
  name TEXT NOT NULL,
  description TEXT,
  is_system INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE permissions (
  id TEXT PRIMARY KEY,               -- e.g. users.manage
  module TEXT NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE role_permissions (
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id),
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  designation TEXT,
  phone TEXT,
  password_hash TEXT,
  status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','active','deactivated')),
  mfa_enabled INTEGER NOT NULL DEFAULT 0,
  mfa_secret TEXT,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  last_login_at TEXT,
  onboarding_completed INTEGER NOT NULL DEFAULT 0,
  preferences TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE user_roles (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES roles(id),
  PRIMARY KEY (user_id, role_id)
);

-- level: state | district | taluka | village ; code refers to that level's code
CREATE TABLE user_jurisdictions (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  level TEXT NOT NULL CHECK (level IN ('state','district','taluka','village')),
  code TEXT NOT NULL,
  PRIMARY KEY (user_id, level, code)
);

CREATE TABLE user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX ix_sessions_user ON user_sessions(user_id);

CREATE TABLE trusted_devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE login_events (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  email TEXT NOT NULL,
  outcome TEXT NOT NULL,             -- success | bad_password | locked | mfa_failed | mfa_required | inactive | unknown_user
  ip TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX ix_login_events_user ON login_events(user_id, created_at);

CREATE TABLE auth_tokens (           -- invitations, password resets, pending MFA challenges
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('invitation','password_reset','mfa_challenge')),
  token_hash TEXT NOT NULL UNIQUE,
  payload TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

-- ============================================================ GEOGRAPHY
CREATE TABLE states (code TEXT PRIMARY KEY, name TEXT NOT NULL, name_mr TEXT);
CREATE TABLE districts (code TEXT PRIMARY KEY, state_code TEXT NOT NULL REFERENCES states(code), name TEXT NOT NULL, name_mr TEXT, lat REAL, lon REAL);
CREATE TABLE talukas (code TEXT PRIMARY KEY, district_code TEXT NOT NULL REFERENCES districts(code), name TEXT NOT NULL, name_mr TEXT, lat REAL, lon REAL);
CREATE TABLE villages (code TEXT PRIMARY KEY, taluka_code TEXT NOT NULL REFERENCES talukas(code), name TEXT NOT NULL, name_mr TEXT, lat REAL, lon REAL, is_demo INTEGER NOT NULL DEFAULT 0);
CREATE INDEX ix_talukas_district ON talukas(district_code);
CREATE INDEX ix_villages_taluka ON villages(taluka_code);

CREATE TABLE parcels (
  id TEXT PRIMARY KEY,
  parcel_code TEXT NOT NULL UNIQUE,  -- survey / gat number + sub-division
  village_code TEXT NOT NULL REFERENCES villages(code),
  area_ha REAL NOT NULL,
  centroid_lat REAL NOT NULL,
  centroid_lon REAL NOT NULL,
  eligibility TEXT NOT NULL DEFAULT 'eligible',
  source TEXT NOT NULL,              -- e.g. 'DEMO-SYNTHETIC' or a cadastral source reference
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX ix_parcels_village ON parcels(village_code);

CREATE TABLE parcel_boundaries (
  id TEXT PRIMARY KEY,
  parcel_id TEXT NOT NULL REFERENCES parcels(id) ON DELETE CASCADE,
  geojson TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  source TEXT NOT NULL
);
CREATE INDEX ix_boundaries_parcel ON parcel_boundaries(parcel_id);

CREATE TABLE parcel_history (
  id TEXT PRIMARY KEY,
  parcel_id TEXT NOT NULL REFERENCES parcels(id) ON DELETE CASCADE,
  event TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

-- ============================================================ AGRICULTURE
CREATE TABLE seasons (code TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT NOT NULL, is_current INTEGER NOT NULL DEFAULT 0);
CREATE TABLE crops (code TEXT PRIMARY KEY, name TEXT NOT NULL, name_mr TEXT, color TEXT NOT NULL, in_model_scope INTEGER NOT NULL DEFAULT 1);
CREATE TABLE crop_catalog (alias TEXT PRIMARY KEY, crop_code TEXT NOT NULL REFERENCES crops(code));  -- DCS name harmonisation

-- Original DCS rows are immutable: never updated, only superseded by new rows.
CREATE TABLE dcs_records (
  id TEXT PRIMARY KEY,
  parcel_id TEXT NOT NULL REFERENCES parcels(id),
  season_code TEXT NOT NULL REFERENCES seasons(code),
  declared_crop_raw TEXT NOT NULL,
  declared_crop TEXT REFERENCES crops(code),
  declared_area_ha REAL,
  recorded_on TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  is_demo INTEGER NOT NULL DEFAULT 0,
  imported_at TEXT NOT NULL
);
CREATE INDEX ix_dcs_parcel_season ON dcs_records(parcel_id, season_code);

-- ============================================================ DATA
CREATE TABLE data_sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,                -- satellite | government | weather | identity | storage | ai
  status TEXT NOT NULL,              -- not_configured | configured | connected | error | demo
  config TEXT NOT NULL DEFAULT '{}',
  last_success_at TEXT,
  last_attempt_at TEXT,
  last_error TEXT,
  provenance TEXT
);

CREATE TABLE datasets (
  id TEXT PRIMARY KEY,
  data_source_id TEXT REFERENCES data_sources(id),
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  season_code TEXT,
  record_count INTEGER NOT NULL DEFAULT 0,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE ingestion_jobs (
  id TEXT PRIMARY KEY,
  data_source_id TEXT REFERENCES data_sources(id),
  kind TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed')),
  detail TEXT NOT NULL DEFAULT '{}',
  started_at TEXT,
  finished_at TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE satellite_scenes (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,            -- sentinel-1 | sentinel-2
  product_id TEXT NOT NULL,
  acquired_at TEXT NOT NULL,
  cloud_pct REAL,
  district_code TEXT REFERENCES districts(code),
  status TEXT NOT NULL,              -- available | ingested | processed | failed
  is_demo INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX ix_scenes_date ON satellite_scenes(acquired_at);

CREATE TABLE parcel_observations (
  id TEXT PRIMARY KEY,
  parcel_id TEXT NOT NULL REFERENCES parcels(id) ON DELETE CASCADE,
  season_code TEXT NOT NULL,
  interval_start TEXT NOT NULL,
  sensor TEXT NOT NULL,
  stats TEXT NOT NULL,
  valid_fraction REAL,
  is_demo INTEGER NOT NULL DEFAULT 0
);

-- ============================================================ AI
CREATE TABLE model_versions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  task TEXT NOT NULL,
  validation_status TEXT NOT NULL,   -- not_validated | validated | rejected
  deployment_status TEXT NOT NULL,   -- draft | shadow | production | retired
  training_dataset_ref TEXT,
  metrics TEXT NOT NULL DEFAULT '{}',
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

-- Model predictions are kept separate from official verification outcomes.
CREATE TABLE crop_predictions (
  id TEXT PRIMARY KEY,
  parcel_id TEXT NOT NULL REFERENCES parcels(id),
  season_code TEXT NOT NULL REFERENCES seasons(code),
  model_version_id TEXT NOT NULL REFERENCES model_versions(id),
  predicted_crop TEXT REFERENCES crops(code),
  class_probs TEXT NOT NULL,
  confidence REAL,
  quality_factor REAL,
  outcome TEXT NOT NULL CHECK (outcome IN ('consistent','potential_discrepancy','inconclusive','insufficient_evidence','not_assessable')),
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX ix_pred_parcel_season ON crop_predictions(parcel_id, season_code);
CREATE INDEX ix_pred_outcome ON crop_predictions(season_code, outcome);

CREATE TABLE agent_runs (
  id TEXT PRIMARY KEY,
  workflow TEXT NOT NULL,
  agent TEXT NOT NULL,
  status TEXT NOT NULL,              -- queued | running | succeeded | failed | awaiting_approval
  trace_id TEXT NOT NULL,
  case_id TEXT,
  summary TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  duration_ms INTEGER,
  is_demo INTEGER NOT NULL DEFAULT 0
);

-- ============================================================ VERIFICATION
CREATE TABLE verification_cases (
  id TEXT PRIMARY KEY,
  case_ref TEXT NOT NULL UNIQUE,
  parcel_id TEXT NOT NULL REFERENCES parcels(id),
  season_code TEXT NOT NULL REFERENCES seasons(code),
  prediction_id TEXT REFERENCES crop_predictions(id),
  dcs_record_id TEXT REFERENCES dcs_records(id),
  priority TEXT NOT NULL CHECK (priority IN ('high','medium','low')),
  risk_score REAL NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('generated','pending_approval','assigned','in_field','submitted','closed_confirmed','closed_discrepancy','closed_inconclusive','suppressed')),
  assigned_to TEXT REFERENCES users(id),
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX ix_cases_status ON verification_cases(season_code, status);
CREATE INDEX ix_cases_parcel ON verification_cases(parcel_id);

CREATE TABLE field_assignments (
  id TEXT PRIMARY KEY,
  case_id TEXT REFERENCES verification_cases(id),
  parcel_id TEXT NOT NULL REFERENCES parcels(id),
  assignee_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL,              -- assigned | in_progress | submitted | overdue
  due_at TEXT NOT NULL,
  is_qa_sample INTEGER NOT NULL DEFAULT 0,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

-- ============================================================ GOVERNANCE
CREATE TABLE approvals (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                -- worklist | report | threshold_change | model_promotion
  subject_ref TEXT NOT NULL,
  title TEXT NOT NULL,
  requested_by TEXT REFERENCES users(id),
  approver_role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  district_code TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  decided_by TEXT REFERENCES users(id)
);

-- Append-only, hash-chained. Update/delete are blocked by triggers (see dialect files).
CREATE TABLE audit_logs (
  seq INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  ts TEXT NOT NULL,
  actor_id TEXT,
  actor_email TEXT,
  action TEXT NOT NULL,
  category TEXT NOT NULL,            -- auth | user | role | data | case | agent | model | export | workspace | settings
  entity_type TEXT,
  entity_id TEXT,
  ip TEXT,
  detail TEXT NOT NULL DEFAULT '{}',
  prev_hash TEXT NOT NULL,
  row_hash TEXT NOT NULL
);
CREATE INDEX ix_audit_ts ON audit_logs(ts);
CREATE INDEX ix_audit_actor ON audit_logs(actor_id);

CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                -- approval | assignment | pipeline | data | case | model
  title TEXT NOT NULL,
  body TEXT,
  link TEXT,
  severity TEXT NOT NULL DEFAULT 'info',
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX ix_notifications_user ON notifications(user_id, read_at);

-- ============================================================ CUSTOMISATION
CREATE TABLE user_workspaces (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE widget_layouts (
  workspace_id TEXT PRIMARY KEY REFERENCES user_workspaces(id) ON DELETE CASCADE,
  layout TEXT NOT NULL,              -- JSON: [{i,type,x,y,w,h,minimized,hidden,config}]
  previous_layout TEXT,              -- last saved version, for "restore previous"
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE dashboard_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role_id TEXT REFERENCES roles(id),
  layout TEXT NOT NULL,
  is_role_default INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE widget_preferences (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  widget_type TEXT NOT NULL,
  config TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY (user_id, widget_type)
);
