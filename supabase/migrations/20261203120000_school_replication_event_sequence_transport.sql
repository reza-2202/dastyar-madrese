-- Carry the committed source stream position through the leased outbox API.
-- Branch-only migration; do not apply to the live Supabase project yet.
BEGIN;

DROP FUNCTION IF EXISTS public.sa_replication_claim_batch(integer);

CREATE FUNCTION public.sa_replication_claim_batch(p_limit integer DEFAULT 50)
RETURNS TABLE (
  event_id uuid, source_id text, table_name text, row_id text, operation text,
  row_revision bigint, event_seq bigint, schema_version integer, authority_epoch bigint,
  occurred_at timestamptz, payload jsonb, lock_token uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, school_private
AS $$
BEGIN
  IF p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'p_limit must be between 1 and 100';
  END IF;

  RETURN QUERY
  WITH candidates AS (
    SELECT o.event_id
    FROM school_private.replication_outbox o
    WHERE o.delivered_at IS NULL
      AND o.next_attempt_at <= clock_timestamp()
      AND (o.locked_until IS NULL OR o.locked_until < clock_timestamp())
    ORDER BY o.event_seq
    FOR UPDATE SKIP LOCKED
    LIMIT p_limit
  ), claimed AS (
    UPDATE school_private.replication_outbox o
    SET lock_token = gen_random_uuid(),
        locked_until = clock_timestamp() + interval '90 seconds',
        attempts = o.attempts + 1
    FROM candidates c
    WHERE o.event_id = c.event_id
    RETURNING o.event_id,o.source_id,o.table_name,o.row_id,o.operation,o.row_revision,
              o.event_seq,o.schema_version,o.authority_epoch,o.occurred_at,o.payload,o.lock_token
  )
  SELECT * FROM claimed ORDER BY event_seq;
END;
$$;

REVOKE ALL ON FUNCTION public.sa_replication_claim_batch(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sa_replication_claim_batch(integer) TO service_role;

COMMIT;
