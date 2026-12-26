-- Preserve the source's globally ordered outbox position in the standby journal.
ALTER TABLE school_change_journal
  ADD COLUMN event_seq INTEGER NOT NULL DEFAULT 0
  CHECK (event_seq >= 0);

CREATE INDEX IF NOT EXISTS idx_school_change_primary_event_seq
  ON school_change_journal(direction,event_seq)
  WHERE direction='primary_to_backup' AND event_seq > 0;
