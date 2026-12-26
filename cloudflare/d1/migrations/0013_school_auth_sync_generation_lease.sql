-- A monotonic generation fences every auth snapshot run. Starting a newer
-- run supersedes every older run; stale pages/finalizers become no-ops.
CREATE TABLE IF NOT EXISTS school_auth_sync_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  generation INTEGER NOT NULL CHECK (generation >= 1),
  active_sync_id TEXT NOT NULL,
  started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
