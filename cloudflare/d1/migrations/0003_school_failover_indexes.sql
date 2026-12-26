-- Additive performance indexes for the isolated school failover Worker.
-- Apply only to dastyar-school-db after taking a D1 export.
-- No rows are changed and no production/Supabase resource is touched.
CREATE INDEX IF NOT EXISTS idx_school_auth_sessions_user_active
  ON school_auth_sessions(user_id, revoked_at, expires_at);

CREATE INDEX IF NOT EXISTS idx_school_auth_audit_occurred
  ON school_auth_audit(occurred_at);

CREATE INDEX IF NOT EXISTS idx_school_change_journal_status_cursor
  ON school_change_journal(sync_status, change_id, received_at);

CREATE INDEX IF NOT EXISTS idx_school_change_journal_received
  ON school_change_journal(received_at);
