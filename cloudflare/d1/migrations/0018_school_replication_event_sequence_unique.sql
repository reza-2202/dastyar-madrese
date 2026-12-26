-- Source event sequence is globally unique for a single source outbox.
-- Refuse duplicate positions rather than allowing ambiguous watermark inventory.
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_change_primary_event_seq_unique
  ON school_change_journal(event_seq)
  WHERE direction='primary_to_backup' AND event_seq > 0;
