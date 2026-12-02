-- Failover auth hardening phase 1.
-- Additive only. Does not read, copy, or alter school or Supabase records.
-- Run only against the dedicated school D1 database after backup.
CREATE TABLE IF NOT EXISTS school_auth_rate_limits (
  fingerprint TEXT PRIMARY KEY NOT NULL,
  window_started_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL CHECK(attempts >= 0),
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_school_auth_rate_limits_updated
  ON school_auth_rate_limits(updated_at);
