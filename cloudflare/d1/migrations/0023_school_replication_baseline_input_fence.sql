-- Freeze incoming baseline chunks/manifests before verification and merge.
-- Branch-only migration: apply only to an isolated D1 database until approved.
CREATE TABLE IF NOT EXISTS school_replication_baseline_fences (
  baseline_id TEXT PRIMARY KEY NOT NULL,
  fenced_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (baseline_id) REFERENCES school_replication_baselines(baseline_id) ON DELETE CASCADE
);
