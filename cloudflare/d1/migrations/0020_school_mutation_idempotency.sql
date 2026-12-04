-- Durable idempotency receipts for standby-originated mutations.
-- Kept separate from school_rows so replay receipts survive row tombstones and
-- allow a client retry to receive the original committed response.
-- No automatic expiry: callers must use a fresh UUID/key for every logical write.
-- This migration does not enable HTTP CRUD or promote the standby.

CREATE TABLE IF NOT EXISTS school_mutation_idempotency (
  actor_user_id TEXT NOT NULL CHECK(length(actor_user_id) BETWEEN 1 AND 128),
  idempotency_key TEXT NOT NULL CHECK(length(idempotency_key) BETWEEN 16 AND 128),
  request_hash TEXT NOT NULL CHECK(length(request_hash) = 43),
  response_json TEXT NOT NULL CHECK(json_valid(response_json)),
  authority_epoch INTEGER NOT NULL CHECK(authority_epoch >= 1),
  created_at TEXT NOT NULL,
  PRIMARY KEY(actor_user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_school_mutation_idempotency_created
  ON school_mutation_idempotency(created_at);
