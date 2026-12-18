-- PostgreSQL: protect audit log and original DCS records from modification.
CREATE OR REPLACE FUNCTION fv_block_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only / immutable', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_no_update BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION fv_block_mutation();
CREATE TRIGGER dcs_no_update BEFORE UPDATE ON dcs_records FOR EACH ROW EXECUTE FUNCTION fv_block_mutation();

-- PostGIS (optional): enable when the extension is available on the server.
-- CREATE EXTENSION IF NOT EXISTS postgis;
-- ALTER TABLE parcel_boundaries ADD COLUMN geom geometry(MultiPolygon, 4326);
-- UPDATE parcel_boundaries SET geom = ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(geojson), 4326));
-- CREATE INDEX ix_boundaries_geom ON parcel_boundaries USING GIST (geom);
