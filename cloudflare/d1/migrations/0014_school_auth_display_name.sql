-- Store the PWA-visible account name separately from the normalized login name.
-- Branch-only preparation. Do not apply to a deployed D1 database until reviewed.
ALTER TABLE school_auth_users
  ADD COLUMN display_name TEXT NOT NULL DEFAULT '';
