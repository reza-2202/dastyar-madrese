-- Persist exact source-to-receiver watermark proofs per baseline.
-- Branch-only migration: apply only to an isolated D1 database until approved.
CREATE TABLE IF NOT EXISTS school_replication_watermark_proofs (
  baseline_id TEXT PRIMARY KEY NOT NULL,
  source_id TEXT NOT NULL,
  authority_epoch INTEGER NOT NULL CHECK (authority_epoch > 0),
  snapshot_start_event_seq INTEGER NOT NULL CHECK (snapshot_start_event_seq >= 0),
  watermark INTEGER NOT NULL CHECK (watermark >= snapshot_start_event_seq),
  expected_events INTEGER NOT NULL CHECK (expected_events >= 0),
  verified_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (baseline_id) REFERENCES school_replication_baselines(baseline_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS school_replication_watermark_proofs_source_idx
  ON school_replication_watermark_proofs(source_id, authority_epoch, watermark);
