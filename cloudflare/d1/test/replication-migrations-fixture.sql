PRAGMA foreign_keys=ON;

CREATE TABLE school_change_journal (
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

CREATE TABLE school_rows (
  table_name TEXT NOT NULL,
  row_id TEXT NOT NULL,
  row_json TEXT NOT NULL,
  source_updated_at TEXT,
  PRIMARY KEY (table_name,row_id)
);

CREATE TABLE school_migration_state (
  id INTEGER PRIMARY KEY,
  baseline_started_at TEXT,
  baseline_source TEXT,
  baseline_complete INTEGER NOT NULL DEFAULT 0,
  return_sync_started_at TEXT,
  return_sync_completed_at TEXT,
  last_change_cursor TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO school_migration_state(id) VALUES (1);

CREATE TABLE school_auth_users (
  user_id TEXT PRIMARY KEY,
  username_norm TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_kdf TEXT NOT NULL DEFAULT 'PBKDF2-SHA256',
  password_iterations INTEGER NOT NULL DEFAULT 310000,
  role TEXT NOT NULL CHECK(role IN ('manager','teacher')),
  class_scope_json TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1,
  must_reset_password INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login_at TEXT
);

CREATE TABLE school_api_schema_registry (
  table_name TEXT PRIMARY KEY,
  storage_mode TEXT NOT NULL DEFAULT 'json_document',
  schema_version INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO school_api_schema_registry(table_name,enabled,notes)
VALUES ('sa_parent_contacts',0,'Unresolved: not present in live public schema inventory');
