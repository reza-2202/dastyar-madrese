-- Complete auth snapshots need a per-run marker so accounts deleted from
-- the Supabase primary can be disabled safely on the standby only after the
-- final page has arrived. A partial/failed snapshot never disables accounts.
ALTER TABLE school_auth_users
  ADD COLUMN last_seen_sync_id TEXT;

CREATE INDEX IF NOT EXISTS idx_school_auth_users_last_seen_sync
  ON school_auth_users(last_seen_sync_id, enabled);
