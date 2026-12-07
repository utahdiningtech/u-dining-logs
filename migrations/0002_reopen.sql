-- A manager can sign a sheet before its period is over. When that happens the
-- station is locked out of a sheet it still needs, so an admin must be able to
-- reopen it. The reopen is recorded, so the audit trail shows the correction
-- rather than hiding it.
ALTER TABLE sheets ADD COLUMN reopened_by TEXT;
ALTER TABLE sheets ADD COLUMN reopened_at TEXT;
ALTER TABLE sheets ADD COLUMN reopen_count INTEGER NOT NULL DEFAULT 0;
