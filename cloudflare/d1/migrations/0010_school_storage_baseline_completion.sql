-- Storage baseline completion state. Additive only; does not provision R2 or touch Supabase objects.
ALTER TABLE school_migration_state
  ADD COLUMN storage_complete INTEGER NOT NULL DEFAULT 0 CHECK(storage_complete IN (0,1));

ALTER TABLE school_storage_mirror
  ADD COLUMN baseline_id TEXT;

CREATE INDEX IF NOT EXISTS idx_school_storage_mirror_baseline
  ON school_storage_mirror(baseline_id, bucket_name, object_key);

CREATE TABLE IF NOT EXISTS school_storage_baselines (
  baseline_id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  authority_epoch INTEGER NOT NULL CHECK(authority_epoch > 0),
  expected_count INTEGER NOT NULL CHECK(expected_count >= 0),
  expected_manifest_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('loading','complete')),
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE school_migration_state
  ADD COLUMN storage_change_sync_ready INTEGER NOT NULL DEFAULT 0 CHECK(storage_change_sync_ready IN (0,1));
