-- Isolated synthetic replication target lab only.
-- Apply only to dastyar-school-schema-lab-20261201 (D1 ID:
-- 9612752e-ecf5-43ec-b2f4-82a01ce4830e). Never apply to school primary D1.
CREATE TABLE IF NOT EXISTS poc_replication_inbox (
  event_id TEXT PRIMARY KEY NOT NULL,
  source_seq INTEGER NOT NULL UNIQUE,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('upsert', 'delete')),
  row_revision INTEGER NOT NULL CHECK (row_revision > 0),
  schema_version INTEGER NOT NULL CHECK (schema_version = 1),
  payload_json TEXT,
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    (operation = 'delete' AND payload_json IS NULL) OR
    (operation = 'upsert' AND json_valid(payload_json))
  )
);

CREATE TABLE IF NOT EXISTS poc_replication_rows (
  entity_id TEXT PRIMARY KEY NOT NULL,
  row_revision INTEGER NOT NULL,
  payload_json TEXT,
  is_deleted INTEGER NOT NULL CHECK (is_deleted IN (0, 1)),
  last_event_id TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    (is_deleted = 1 AND payload_json IS NULL) OR
    (is_deleted = 0 AND json_valid(payload_json))
  )
);

CREATE TABLE IF NOT EXISTS poc_replication_cursor (
  singleton_id INTEGER PRIMARY KEY NOT NULL CHECK (singleton_id = 1),
  last_contiguous_seq INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO poc_replication_cursor(singleton_id, last_contiguous_seq)
VALUES (1, 0);

CREATE INDEX IF NOT EXISTS idx_poc_replication_inbox_entity_revision
  ON poc_replication_inbox(entity_id, row_revision);
