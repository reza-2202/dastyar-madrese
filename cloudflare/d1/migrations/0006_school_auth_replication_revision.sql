-- Track the Supabase source revision for mirrored teacher/manager credentials.
-- Passwords are never stored in the replication journal or copied to D1 in plaintext.
ALTER TABLE school_auth_users
  ADD COLUMN source_revision INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_school_auth_users_source_revision
  ON school_auth_users(source_revision);
