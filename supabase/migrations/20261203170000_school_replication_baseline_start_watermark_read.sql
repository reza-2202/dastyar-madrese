-- Read the fenced start sequence for one active source baseline.
-- Branch-only migration: do not apply to the live school project until approved.
BEGIN;
CREATE OR REPLACE FUNCTION public.sa_replication_baseline_start_watermark(p_baseline_id uuid)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, school_private
AS $$
DECLARE
  v_start bigint;
BEGIN
  IF p_baseline_id IS NULL THEN
    RAISE EXCEPTION 'p_baseline_id is required';
  END IF;
  SELECT b.start_event_seq INTO v_start
  FROM school_private.replication_baselines b
  WHERE b.baseline_id = p_baseline_id AND b.status = 'loading';
  IF NOT FOUND OR v_start IS NULL THEN
    RAISE EXCEPTION 'active baseline start watermark not found';
  END IF;
  RETURN v_start;
END;
$$;
REVOKE ALL ON FUNCTION public.sa_replication_baseline_start_watermark(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sa_replication_baseline_start_watermark(uuid)
  TO service_role;
COMMENT ON FUNCTION public.sa_replication_baseline_start_watermark(uuid) IS
  'Returns the immutable outbox boundary captured immediately before the baseline snapshot; service-role only.';
COMMIT;
