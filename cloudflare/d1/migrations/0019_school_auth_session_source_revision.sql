-- Bind every authenticated session to the exact mirrored Supabase account revision.
-- Additive, branch/lab only. Stale account snapshots cannot keep an older session alive.
ALTER TABLE school_auth_sessions
  ADD COLUMN source_revision INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_school_auth_sessions_source_revision
  ON school_auth_sessions(user_id, source_revision);
