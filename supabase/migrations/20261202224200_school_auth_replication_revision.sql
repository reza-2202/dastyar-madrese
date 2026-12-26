-- Adds a monotonic revision for the trusted server-side credential mirror.
-- Branch-only preparation: do NOT apply to the live school Supabase project until reviewed.
BEGIN;

ALTER TABLE public.sa_users
  ADD COLUMN IF NOT EXISTS auth_revision bigint NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.sa_users'::regclass
      AND conname = 'sa_users_auth_revision_positive'
  ) THEN
    ALTER TABLE public.sa_users
      ADD CONSTRAINT sa_users_auth_revision_positive CHECK (auth_revision > 0);
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.bump_sa_users_auth_revision()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF (NEW.username, NEW.full_name, NEW.password, NEW.role, NEW.class_ids)
     IS DISTINCT FROM
     (OLD.username, OLD.full_name, OLD.password, OLD.role, OLD.class_ids) THEN
    NEW.auth_revision := OLD.auth_revision + 1;
  ELSE
    NEW.auth_revision := OLD.auth_revision;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sa_users_auth_revision_before_update ON public.sa_users;
CREATE TRIGGER sa_users_auth_revision_before_update
BEFORE UPDATE ON public.sa_users
FOR EACH ROW
EXECUTE FUNCTION public.bump_sa_users_auth_revision();

REVOKE ALL ON FUNCTION public.bump_sa_users_auth_revision() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bump_sa_users_auth_revision() FROM anon, authenticated;

COMMIT;
