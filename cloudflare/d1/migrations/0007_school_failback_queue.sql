-- Durable lease/retry fields for D1 -> Supabase failback delivery.
-- This migration does not promote the backup or enable teacher traffic.

ALTER TABLE school_change_journal
  ADD COLUMN failback_attempts INTEGER NOT NULL DEFAULT 0
  CHECK (failback_attempts >= 0);

ALTER TABLE school_change_journal
  ADD COLUMN failback_next_attempt_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE school_change_journal
  ADD COLUMN failback_locked_until TEXT;

ALTER TABLE school_change_journal
  ADD COLUMN failback_lock_token TEXT;

ALTER TABLE school_change_journal
  ADD COLUMN failback_last_error TEXT;

CREATE INDEX IF NOT EXISTS idx_school_failback_pending
  ON school_change_journal(direction, sync_status, failback_next_attempt_at, received_at)
  WHERE direction='backup_to_primary' AND sync_status='pending';
