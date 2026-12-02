-- Staged, verifiable initial copy from Supabase into the standby D1 database.
-- Requires 0004_school_replication_core.sql. Does not promote D1 or enable teacher traffic.

CREATE TABLE IF NOT EXISTS school_replication_baselines (
  baseline_id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  authority_epoch INTEGER NOT NULL,
  schema_version INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('loading','complete')),
  manifest_hash TEXT,
  expected_tables INTEGER NOT NULL DEFAULT 0,
  expected_rows INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS school_replication_baseline_tables (
  baseline_id TEXT NOT NULL,
  table_name TEXT NOT NULL,
  expected_rows INTEGER NOT NULL DEFAULT -1,
  expected_hash TEXT NOT NULL DEFAULT 'pending',
  PRIMARY KEY (baseline_id, table_name),
  FOREIGN KEY (baseline_id) REFERENCES school_replication_baselines(baseline_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS school_replication_baseline_chunks (
  baseline_id TEXT NOT NULL,
  table_name TEXT NOT NULL,
  chunk_id TEXT NOT NULL,
  chunk_hash TEXT NOT NULL,
  row_count INTEGER NOT NULL CHECK (row_count >= 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (baseline_id, table_name, chunk_id),
  FOREIGN KEY (baseline_id, table_name)
    REFERENCES school_replication_baseline_tables(baseline_id, table_name) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS school_replication_baseline_rows (
  baseline_id TEXT NOT NULL,
  table_name TEXT NOT NULL,
  row_id TEXT NOT NULL,
  row_json TEXT NOT NULL,
  row_hash TEXT NOT NULL,
  PRIMARY KEY (baseline_id, table_name, row_id),
  FOREIGN KEY (baseline_id, table_name)
    REFERENCES school_replication_baseline_tables(baseline_id, table_name) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_school_baseline_rows_scan
  ON school_replication_baseline_rows(baseline_id, table_name, row_id);

CREATE INDEX IF NOT EXISTS idx_school_baseline_chunks_scan
  ON school_replication_baseline_chunks(baseline_id, table_name);
