-- Bounded, read-only source manifest pages for exact D1 watermark verification.
-- Branch-only: do not apply to the live Supabase project until separately approved.
BEGIN;

CREATE OR REPLACE FUNCTION public.sa_replication_read_watermark_manifest(
  p_watermark bigint,
  p_after_event_seq bigint DEFAULT 0,
  p_limit integer DEFAULT 100
)
RETURNS TABLE (
  event_seq bigint,
  event_id uuid,
  table_name text,
  row_id text,
  operation text,
  row_revision bigint,
  schema_version integer,
  authority_epoch bigint,
  occurred_at timestamptz,
  payload jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, school_private
AS $$
BEGIN
  IF p_watermark IS NULL OR p_watermark < 0 OR
     p_after_event_seq IS NULL OR p_after_event_seq < 0 OR
     p_after_event_seq > p_watermark OR
     p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'Invalid watermark manifest page arguments';
  END IF;

  RETURN QUERY
  SELECT o.event_seq,o.event_id,o.table_name,o.row_id,o.operation,o.row_revision,
         o.schema_version,o.authority_epoch,o.occurred_at,o.payload
  FROM school_private.replication_outbox o
  WHERE o.event_seq > p_after_event_seq AND o.event_seq <= p_watermark
  ORDER BY o.event_seq
  LIMIT p_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.sa_replication_read_watermark_manifest(bigint,bigint,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sa_replication_read_watermark_manifest(bigint,bigint,integer)
  TO service_role;

COMMENT ON FUNCTION public.sa_replication_read_watermark_manifest(bigint,bigint,integer) IS
  'Returns bounded source outbox pages for exact receiver comparison. Caller canonicalizes each event with the same stable JSON algorithm as the receiver; this function is read-only.';

COMMIT;
