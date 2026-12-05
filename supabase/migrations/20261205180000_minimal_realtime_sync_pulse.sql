-- Realtime sends only a school-wide monotonic change pulse.
-- Record IDs and class scopes remain exclusively in the token-authorized Delta RPC.
CREATE TABLE IF NOT EXISTS public.sa_sync_pulse (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  seq bigint NOT NULL DEFAULT 0
);

ALTER TABLE public.sa_sync_pulse ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sa_sync_pulse_read_signal ON public.sa_sync_pulse;
CREATE POLICY sa_sync_pulse_read_signal
  ON public.sa_sync_pulse
  FOR SELECT
  TO anon, authenticated
  USING (id = 1);

REVOKE ALL ON TABLE public.sa_sync_pulse FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.sa_sync_pulse TO anon, authenticated;

INSERT INTO public.sa_sync_pulse (id, seq)
SELECT 1, COALESCE(MAX(seq), 0)
FROM public.sa_sync_changes
ON CONFLICT (id) DO UPDATE
SET seq = GREATEST(public.sa_sync_pulse.seq, EXCLUDED.seq);

CREATE OR REPLACE FUNCTION public.bump_sa_sync_pulse()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  INSERT INTO public.sa_sync_pulse (id, seq)
  VALUES (1, NEW.seq)
  ON CONFLICT (id) DO UPDATE
    SET seq = GREATEST(public.sa_sync_pulse.seq, EXCLUDED.seq);
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.bump_sa_sync_pulse() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sa_sync_changes_pulse ON public.sa_sync_changes;
CREATE TRIGGER trg_sa_sync_changes_pulse
  AFTER INSERT ON public.sa_sync_changes
  FOR EACH ROW
  EXECUTE FUNCTION public.bump_sa_sync_pulse();

-- A missing publication in isolated/local PostgreSQL is expected.
-- Supabase production has this publication and receives only the two-column pulse.
DO $publication$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.sa_sync_pulse;
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END;
  END IF;
END;
$publication$;
