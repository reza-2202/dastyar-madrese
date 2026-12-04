-- Additive D1 support for the school primary-to-backup replication journal.
-- Apply only after the Worker code and source outbox contract have been reviewed.
-- This migration does not enable the school API or teacher traffic.

ALTER TABLE school_change_journal
  ADD COLUMN row_revision INTEGER NOT NULL DEFAULT 0;

ALTER TABLE school_change_journal
  ADD COLUMN schema_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE school_change_journal
  ADD COLUMN authority_epoch INTEGER NOT NULL DEFAULT 1;

ALTER TABLE school_change_journal
  ADD COLUMN direction TEXT NOT NULL DEFAULT 'primary_to_backup'
  CHECK (direction IN ('primary_to_backup', 'backup_to_primary'));

ALTER TABLE school_rows
  ADD COLUMN row_revision INTEGER NOT NULL DEFAULT 0;

ALTER TABLE school_rows
  ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0
  CHECK (is_deleted IN (0, 1));

ALTER TABLE school_rows
  ADD COLUMN last_event_id TEXT;

ALTER TABLE school_rows
  ADD COLUMN row_hash TEXT NOT NULL DEFAULT '';

ALTER TABLE school_migration_state
  ADD COLUMN authority_epoch INTEGER NOT NULL DEFAULT 1;

ALTER TABLE school_migration_state
  ADD COLUMN authority_mode TEXT NOT NULL DEFAULT 'standby'
  CHECK (authority_mode IN ('standby', 'backup_active', 'failback'));

ALTER TABLE school_migration_state
  ADD COLUMN replication_source_id TEXT NOT NULL DEFAULT 'supabase-school-primary';

ALTER TABLE school_migration_state
  ADD COLUMN replication_schema_version INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_school_change_primary_row_revision
  ON school_change_journal(table_name, row_id, row_revision)
  WHERE direction = 'primary_to_backup' AND row_revision > 0;

CREATE INDEX IF NOT EXISTS idx_school_change_direction_status
  ON school_change_journal(direction, sync_status, received_at);

CREATE INDEX IF NOT EXISTS idx_school_rows_live_lookup
  ON school_rows(table_name, is_deleted, row_id);
