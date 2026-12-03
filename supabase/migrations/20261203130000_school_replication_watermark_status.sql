-- Read-only source-side proof inputs for a bounded replication watermark.
-- This does not mark a baseline complete; it only reports whether every
-- outbox event at or below the requested committed boundary is acknowledged.
BEGIN;

CREATE OR REPLACE FUNCTION public.sa_replication_watermark_status(p_watermark bigint)
RETURNS TABLE (
  watermark bigint,
  total_events bigint,
  delivered_events bigint,
  pending_events bigint,
  active_leases bigint,
  retry_wait_events bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, school_private
AS $$
BEGIN
  IF p_watermark IS NULL OR p_watermark < 0 THEN
    RAISE EXCEPTION 'p_watermark must be a non-negative integer';
  END IF;

  RETURN QUERY
  SELECT
    p_watermark,
    count(*)::bigint,
    count(*) FILTER (WHERE o.delivered_at IS NOT NULL)::bigint,
    count(*) FILTER (WHERE o.delivered_at IS NULL)::bigint,
    count(*) FILTER (
      WHERE o.delivered_at IS NULL AND o.locked_until > clock_timestamp()
    )::bigint,
    count(*) FILTER (
      WHERE o.delivered_at IS NULL
        AND o.next_attempt_at > clock_timestamp()
        AND (o.locked_until IS NULL OR o.locked_until <= clock_timestamp())
    )::bigint
  FROM school_private.replication_outbox o
  WHERE o.event_seq <= p_watermark;
END;
$$;

REVOKE ALL ON FUNCTION public.sa_replication_watermark_status(bigint)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sa_replication_watermark_status(bigint)
  TO service_role;

COMMENT ON FUNCTION public.sa_replication_watermark_status(bigint) IS
  'Read-only source outbox status at a fenced watermark. pending_events must be zero before source-side drain is considered complete; receiver proof is separately required.';

COMMIT;
