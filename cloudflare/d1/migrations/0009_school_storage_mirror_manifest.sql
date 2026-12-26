-- D1 manifest for verified binary objects mirrored to the Cloudflare R2 standby bucket.
-- This migration does not create an R2 bucket or copy any production objects.
CREATE TABLE IF NOT EXISTS school_storage_mirror (
  bucket_name TEXT NOT NULL CHECK(bucket_name IN ('student-photos','teacher-documents','teacher-shared-inbox')),
  object_key TEXT NOT NULL,
  event_id TEXT NOT NULL,
  source_revision INTEGER NOT NULL CHECK(source_revision > 0),
  content_sha256 TEXT,
  content_type TEXT,
  byte_size INTEGER NOT NULL DEFAULT 0 CHECK(byte_size >= 0),
  is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(bucket_name, object_key),
  UNIQUE(event_id)
);
CREATE INDEX IF NOT EXISTS idx_school_storage_mirror_revision
  ON school_storage_mirror(bucket_name, source_revision);
