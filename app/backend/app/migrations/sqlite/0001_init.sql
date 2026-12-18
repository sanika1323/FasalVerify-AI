-- SQLite: protect audit log and original DCS records from modification.
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit_logs is append-only'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit_logs is append-only'); END;
CREATE TRIGGER dcs_no_update BEFORE UPDATE ON dcs_records BEGIN SELECT RAISE(ABORT, 'dcs_records are immutable source records'); END;
