-- Per-user layout of the GIS workspace (open widgets, their positions, basemap, layer settings, camera).
-- Stored per workspace membership, plus one layout for when no workspace is open.
ALTER TABLE workspace_members ADD COLUMN ui_layout TEXT NOT NULL DEFAULT '{}';
ALTER TABLE users ADD COLUMN gis_layout TEXT NOT NULL DEFAULT '{}';
