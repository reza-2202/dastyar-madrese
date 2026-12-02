-- Reproducible base tables for the isolated school replication database.
-- IF NOT EXISTS keeps this safe for the already-provisioned D1 lab database.
CREATE TABLE IF NOT EXISTS school_migration_state (
  id INTEGER PRIMARY KEY,
  baseline_started_at TEXT,
  baseline_source TEXT,
  baseline_complete INTEGER NOT NULL DEFAULT 0,
  return_sync_started_at TEXT,
  return_sync_completed_at TEXT,
  last_change_cursor TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO school_migration_state(id) VALUES (1);

CREATE TABLE IF NOT EXISTS school_rows (
  table_name TEXT NOT NULL,
  row_id TEXT NOT NULL,
  row_json TEXT NOT NULL,
  source_updated_at TEXT,
  PRIMARY KEY (table_name, row_id)
);

CREATE TABLE IF NOT EXISTS school_change_journal (
  change_id TEXT PRIMARY KEY,
  source_device TEXT NOT NULL,
  table_name TEXT NOT NULL,
  row_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  payload_json TEXT,
  occurred_at TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sync_status TEXT NOT NULL DEFAULT 'pending',
  payload_hash TEXT
);
