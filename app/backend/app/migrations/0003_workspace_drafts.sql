-- FasalVerify AI · 0003 · draft workspaces; lock out legacy demonstration accounts
-- A draft workspace has its basic information saved but no geography yet.
ALTER TABLE workspaces ADD COLUMN is_draft INTEGER NOT NULL DEFAULT 0;

-- Earlier development builds created demonstration accounts with a published password.
-- They are deactivated (not deleted, so the audit trail stays intact) and signed out.
UPDATE users SET status = 'deactivated' WHERE email LIKE '%@fasalverify.demo';
DELETE FROM user_sessions WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@fasalverify.demo');
DELETE FROM trusted_devices WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@fasalverify.demo');
