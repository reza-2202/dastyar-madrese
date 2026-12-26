-- Preserve the source PostgreSQL row revision in every staged baseline row.
-- This prevents an older, delayed outbox event from overwriting a newer snapshot.
ALTER TABLE school_replication_baseline_rows
  ADD COLUMN row_revision INTEGER NOT NULL DEFAULT 0
  CHECK (row_revision >= 0);
