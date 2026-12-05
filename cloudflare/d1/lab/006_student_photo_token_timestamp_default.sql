-- Lab-only fix: keep the source timestamptz default offset-aware.
-- PostgreSQL expires_at DEFAULT is now() + interval '12 hours'.
-- SQLite datetime() emitted a timezone-naive value; strftime emits UTC RFC3339 text.
-- This migration is only for the isolated D1 lab and preserves existing rows.

CREATE TABLE sa_student_photo_tokens__expires_default_fix (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab',abs(random()) % 4 + 1,1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))),
  token TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  role TEXT NOT NULL,
  class_ids TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(class_ids) AND json_type(class_ids)='array'),
  expires_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now','+12 hours')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_used_at TEXT
);

INSERT INTO sa_student_photo_tokens__expires_default_fix
  (id, token, user_id, username, role, class_ids, expires_at, created_at, last_used_at)
SELECT id, token, user_id, username, role, class_ids, expires_at, created_at, last_used_at
FROM sa_student_photo_tokens;

DROP TABLE sa_student_photo_tokens;
ALTER TABLE sa_student_photo_tokens__expires_default_fix RENAME TO sa_student_photo_tokens;
