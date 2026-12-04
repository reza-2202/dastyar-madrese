-- Snapshot/catch-up fencing primitives for the school primary -> D1 standby.
-- Additive, branch-only preparation. Do not apply to the live school project
-- until the complete dispatcher/receiver protocol and maintenance plan are approved.

BEGIN;

-- A transaction-level shared lock is acquired by every source-row writer.
-- Writers remain concurrent with each other. A snapshot/watermark operation
-- takes the matching exclusive lock, briefly waiting for all earlier writers
-- to commit and preventing later writers from entering until its transaction
-- commits. This gives the replication stream a provable commit boundary.
CREATE OR REPLACE FUNCTION school_private.replication_writer_barrier()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, school_private
AS $writer$
BEGIN
  PERFORM pg_advisory_xact_lock_shared(1398030674, 1);
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$writer$;

REVOKE ALL ON FUNCTION school_private.replication_writer_barrier() FROM PUBLIC, anon, authenticated;

DO $triggers$
DECLARE
  v_table text;
  v_tables text[] := ARRAY[
    'sa_achievements','sa_activities','sa_attendance','sa_class_homework',
    'sa_class_homework_feedback','sa_classes','sa_competencies','sa_discipline',
    'sa_documents','sa_evaluations','sa_finance','sa_homework_feedback',
    'sa_homework_tasks','sa_messages','sa_scores','sa_shared_inbox_files',
    'sa_student_guidance','sa_students','sa_teacher_parent_link_permission',
    'sa_users','sa_weekly_schedules'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    IF to_regclass(format('public.%I',v_table)) IS NULL THEN
      RAISE EXCEPTION 'Required replication source table public.% is missing',v_table;
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS school_replication_writer_barrier ON public.%I',v_table);
    EXECUTE format(
      'CREATE TRIGGER school_replication_writer_barrier BEFORE INSERT OR UPDATE OR DELETE ON public.%I ' ||
      'FOR EACH ROW EXECUTE FUNCTION school_private.replication_writer_barrier()',v_table
    );
  END LOOP;
END;
$triggers$;

-- event_seq is a monotonic stream position. Sequence allocation alone is not
-- treated as commit order; the advisory-lock barrier makes a captured MAX safe.
CREATE SEQUENCE IF NOT EXISTS school_private.replication_outbox_event_seq;
ALTER TABLE school_private.replication_outbox
  ADD COLUMN IF NOT EXISTS event_seq bigint;

UPDATE school_private.replication_outbox
SET event_seq = nextval('school_private.replication_outbox_event_seq')
WHERE event_seq IS NULL;

ALTER TABLE school_private.replication_outbox
  ALTER COLUMN event_seq SET DEFAULT nextval('school_private.replication_outbox_event_seq'),
  ALTER COLUMN event_seq SET NOT NULL;

ALTER SEQUENCE school_private.replication_outbox_event_seq
  OWNED BY school_private.replication_outbox.event_seq;

SELECT setval(
  'school_private.replication_outbox_event_seq',
  GREATEST(COALESCE((SELECT max(event_seq) FROM school_private.replication_outbox),0),1),
  EXISTS (SELECT 1 FROM school_private.replication_outbox)
);

CREATE UNIQUE INDEX IF NOT EXISTS replication_outbox_event_seq_uidx
  ON school_private.replication_outbox(event_seq);

ALTER TABLE school_private.replication_baselines
  ADD COLUMN IF NOT EXISTS start_event_seq bigint;

-- The wrapper keeps the exclusive transaction lock while the existing
-- one-statement MVCC snapshot is created. All earlier source writes have
-- committed; all later writes receive event_seq values above this watermark.
CREATE OR REPLACE FUNCTION public.sa_replication_create_fenced_baseline_snapshot()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, school_private
AS $snapshot$
DECLARE
  v_start_seq bigint;
  v_baseline_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(1398030674, 1);
  SELECT COALESCE(max(event_seq),0) INTO v_start_seq
  FROM school_private.replication_outbox;

  v_baseline_id := public.sa_replication_create_baseline_snapshot();

  UPDATE school_private.replication_baselines
  SET start_event_seq = v_start_seq
  WHERE baseline_id = v_baseline_id AND status = 'loading';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Could not persist baseline stream boundary';
  END IF;
  RETURN v_baseline_id;
END;
$snapshot$;

-- A second exclusive barrier captures a final finite catch-up boundary.
-- The caller must drain and verify every outbox event <= this value before
-- asking the receiver to publish baseline_complete. Events created afterwards
-- necessarily have a larger sequence and continue through normal replication.
CREATE OR REPLACE FUNCTION public.sa_replication_capture_outbox_watermark()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, school_private
AS $watermark$
DECLARE
  v_watermark bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(1398030674, 1);
  SELECT COALESCE(max(event_seq),0) INTO v_watermark
  FROM school_private.replication_outbox;
  RETURN v_watermark;
END;
$watermark$;

REVOKE ALL ON FUNCTION public.sa_replication_create_fenced_baseline_snapshot() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sa_replication_capture_outbox_watermark() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sa_replication_create_fenced_baseline_snapshot() TO service_role;
GRANT EXECUTE ON FUNCTION public.sa_replication_capture_outbox_watermark() TO service_role;

COMMENT ON COLUMN school_private.replication_outbox.event_seq IS
  'Monotonic stream position; only a transaction advisory-lock barrier makes MAX(event_seq) a committed high-water mark.';
COMMENT ON COLUMN school_private.replication_baselines.start_event_seq IS
  'Committed outbox high-water mark immediately before this MVCC baseline snapshot.';

COMMIT;
