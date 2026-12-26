-- Lab-only precision correction for sa_finance.
-- Source UI labels amounts in Toman and currently accepts whole-number amounts (step=1).
-- The production catalog has 44 rows and the read-only aggregate audit found 0 fractional
-- amounts at capture time. Do NOT copy production rows as part of this migration.
-- This migration is deliberately fail-closed: copying any fractional value into the new
-- INTEGER column violates typeof(amount)='integer' and aborts the D1 batch/transaction.
-- Apply only to the isolated schema lab until Worker/API integer validation is implemented.

CREATE TABLE sa_finance__integer_amount (
  id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  date TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount > 0 AND typeof(amount) = 'integer'),
  topic TEXT NOT NULL,
  notes TEXT,
  created_by TEXT,
  created_role TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  approved_by TEXT,
  approved_at TEXT,
  approval_text TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
);

-- If any legacy amount is fractional, this insert fails the CHECK constraint.
INSERT INTO sa_finance__integer_amount (
  id, student_id, class_id, date, amount, topic, notes, created_by, created_role,
  status, approved_by, approved_at, approval_text, created_at
)
SELECT
  id, student_id, class_id, date, amount, topic, notes, created_by, created_role,
  status, approved_by, approved_at, approval_text, created_at
FROM sa_finance;

DROP TABLE sa_finance;
ALTER TABLE sa_finance__integer_amount RENAME TO sa_finance;
