-- Guarded, idempotent D1 -> Supabase failback applier.
-- Source only: do not apply to the live school project without a separately
-- approved, rehearsed cutover. This migration does not promote either server.

CREATE TABLE IF NOT EXISTS school_private.replication_control (
  id smallint PRIMARY KEY CHECK (id = 1),
  authority_mode text NOT NULL CHECK (authority_mode IN ('primary','backup_active','failback')),
  authority_epoch bigint NOT NULL CHECK (authority_epoch > 0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

INSERT INTO school_private.replication_control(id,authority_mode,authority_epoch)
VALUES (1,'primary',1)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS school_private.replication_applied_backup_events (
  event_id uuid PRIMARY KEY,
  authority_epoch bigint NOT NULL,
  table_name text NOT NULL,
  row_id text NOT NULL,
  operation text NOT NULL CHECK (operation IN ('insert','update','delete')),
  row_revision bigint NOT NULL CHECK (row_revision > 0),
  event_body jsonb NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(table_name,row_id,row_revision)
);

CREATE INDEX IF NOT EXISTS replication_applied_backup_epoch_idx
  ON school_private.replication_applied_backup_events(authority_epoch,applied_at,event_id);

ALTER TABLE school_private.replication_control ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_private.replication_applied_backup_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA school_private FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA school_private TO service_role;

-- The failback applier marks its transaction locally so source outbox triggers
-- do not echo the same backup-originated write back into the primary->backup queue.
CREATE OR REPLACE FUNCTION school_private.capture_replication_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, school_private
AS $capture$
DECLARE
  v_row jsonb;
  v_row_id text;
  v_operation text;
  v_payload jsonb;
  v_revision bigint;
  v_mode text;
BEGIN
  IF current_setting('school.replication_apply', true) = 'true' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;

  SELECT authority_mode INTO v_mode
  FROM school_private.replication_control WHERE id=1;
  IF v_mode IS DISTINCT FROM 'primary' THEN
    RAISE EXCEPTION 'Primary writes are fenced while authority mode is %',COALESCE(v_mode,'unknown')
      USING ERRCODE='55000';
  END IF;

  IF TG_OP = 'UPDATE' AND to_jsonb(OLD) = to_jsonb(NEW) THEN RETURN NEW; END IF;
  IF TG_OP = 'DELETE' THEN
    v_row := to_jsonb(OLD); v_operation := 'delete';
  ELSE
    v_row := to_jsonb(NEW); v_operation := lower(TG_OP);
  END IF;

  v_row_id := v_row ->> 'id';
  IF v_row_id IS NULL OR v_row_id = '' THEN
    RAISE EXCEPTION 'Replication requires a stable id for %.%',TG_TABLE_SCHEMA,TG_TABLE_NAME;
  END IF;

  v_payload := CASE WHEN v_operation='delete' THEN NULL
    ELSE school_private.strip_sensitive_jsonb(v_row) END;

  INSERT INTO school_private.replication_row_revisions(table_name,row_id,revision,updated_at)
  VALUES (TG_TABLE_NAME,v_row_id,1,clock_timestamp())
  ON CONFLICT(table_name,row_id) DO UPDATE
    SET revision=school_private.replication_row_revisions.revision+1,
        updated_at=clock_timestamp()
  RETURNING revision INTO v_revision;

  INSERT INTO school_private.replication_outbox
    (table_name,row_id,operation,row_revision,schema_version,authority_epoch,occurred_at,payload)
  SELECT TG_TABLE_NAME,v_row_id,v_operation,v_revision,1,c.authority_epoch,clock_timestamp(),v_payload
  FROM school_private.replication_control c WHERE c.id=1 AND c.authority_mode='primary';

  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$capture$;

CREATE OR REPLACE FUNCTION public.sa_replication_begin_failback(p_authority_epoch bigint)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, school_private
AS $begin$
DECLARE
  v_count integer;
BEGIN
  UPDATE school_private.replication_control
  SET authority_mode='failback',updated_at=clock_timestamp()
  WHERE id=1 AND authority_mode='backup_active' AND authority_epoch=p_authority_epoch;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count=1 OR EXISTS (
    SELECT 1 FROM school_private.replication_control
    WHERE id=1 AND authority_mode='failback' AND authority_epoch=p_authority_epoch
  );
END;
$begin$;

CREATE OR REPLACE FUNCTION public.sa_replication_apply_backup_batch(
  p_authority_epoch bigint,
  p_events jsonb
)
RETURNS TABLE(applied integer,duplicates integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, school_private
AS $apply$
DECLARE
  v_event jsonb;
  v_event_id uuid;
  v_table text;
  v_row_id text;
  v_operation text;
  v_revision bigint;
  v_existing jsonb;
  v_current_revision bigint;
  v_payload jsonb;
  v_existing_password text;
  v_existing_auth_revision bigint;
  v_columns text;
  v_sql text;
  v_count integer := 0;
  v_duplicates integer := 0;
  v_allowed text[] := ARRAY[
    'sa_achievements','sa_activities','sa_attendance','sa_class_homework',
    'sa_class_homework_feedback','sa_classes','sa_competencies','sa_discipline',
    'sa_documents','sa_evaluations','sa_finance','sa_homework_feedback',
    'sa_homework_tasks','sa_messages','sa_scores','sa_shared_inbox_files',
    'sa_student_guidance','sa_students','sa_teacher_parent_link_permission',
    'sa_users','sa_weekly_schedules'
  ];
BEGIN
  IF p_events IS NULL OR jsonb_typeof(p_events) <> 'array' OR jsonb_array_length(p_events) < 1 OR
     jsonb_array_length(p_events) > 50 THEN
    RAISE EXCEPTION 'Invalid failback batch size';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM school_private.replication_control
    WHERE id=1 AND authority_mode='failback' AND authority_epoch=p_authority_epoch) THEN
    RAISE EXCEPTION 'Failback authority fence rejected batch' USING ERRCODE='55000';
  END IF;

  PERFORM set_config('school.replication_apply','true',true);

  FOR v_event IN SELECT value FROM jsonb_array_elements(p_events) LOOP
    v_event_id := (v_event->>'event_id')::uuid;
    v_table := v_event->>'table_name';
    v_row_id := v_event->>'row_id';
    v_operation := v_event->>'operation';
    v_revision := (v_event->>'row_revision')::bigint;
    v_payload := v_event->'payload';

    IF v_table IS NULL OR NOT (v_table=ANY(v_allowed)) OR
       v_row_id IS NULL OR v_row_id='' OR length(v_row_id)>256 OR
       v_operation IS NULL OR v_operation NOT IN ('insert','update','delete') OR
       COALESCE((v_event->>'schema_version')::integer,0) <> 1 OR
       v_revision IS NULL OR v_revision<1 OR
       (v_operation='delete' AND v_payload IS DISTINCT FROM 'null'::jsonb) OR
       (v_operation IN ('insert','update') AND
         (jsonb_typeof(v_payload)<>'object' OR v_payload->>'id' IS DISTINCT FROM v_row_id OR
          school_private.strip_sensitive_jsonb(v_payload) IS DISTINCT FROM v_payload)) THEN
      RAISE EXCEPTION 'Invalid or sensitive failback event';
    END IF;
    IF COALESCE((v_event->>'authority_epoch')::bigint,p_authority_epoch) <> p_authority_epoch THEN
      RAISE EXCEPTION 'Failback event epoch mismatch';
    END IF;

    SELECT event_body INTO v_existing
    FROM school_private.replication_applied_backup_events WHERE event_id=v_event_id;
    IF FOUND THEN
      IF v_existing IS DISTINCT FROM v_event THEN
        RAISE EXCEPTION 'Failback event id replay conflict';
      END IF;
      v_duplicates := v_duplicates+1;
      CONTINUE;
    END IF;

    IF EXISTS (SELECT 1 FROM school_private.replication_applied_backup_events
      WHERE table_name=v_table AND row_id=v_row_id AND row_revision=v_revision) THEN
      RAISE EXCEPTION 'Failback row revision conflict';
    END IF;

    SELECT revision INTO v_current_revision
    FROM school_private.replication_row_revisions
    WHERE table_name=v_table AND row_id=v_row_id;
    IF COALESCE(v_current_revision,0) >= v_revision THEN
      RAISE EXCEPTION 'Failback row revision is not newer than primary revision';
    END IF;

    IF v_operation='delete' THEN
      EXECUTE format('DELETE FROM public.%I WHERE id::text=$1',v_table) USING v_row_id;
    ELSE
      -- The legacy school login stores a password in sa_users. That field is
      -- intentionally absent from D1; preserve the primary's existing value
      -- during a metadata/role update and never synthesize or reset it here.
      IF v_table='sa_users' THEN
        EXECUTE 'SELECT password,auth_revision FROM public.sa_users WHERE id::text=$1'
          INTO v_existing_password,v_existing_auth_revision USING v_row_id;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'New sa_users records cannot be created during failback';
        END IF;
        v_payload := v_payload || jsonb_build_object(
          'password',v_existing_password,
          'auth_revision',v_existing_auth_revision
        );
      END IF;

      SELECT string_agg(format('%I=EXCLUDED.%I',column_name,column_name),', ' ORDER BY ordinal_position)
      INTO v_columns
      FROM information_schema.columns
      WHERE table_schema='public' AND table_name=v_table
        AND column_name<>'id' AND is_generated='NEVER';
      v_sql := format(
        'INSERT INTO public.%I SELECT * FROM jsonb_populate_record(NULL::public.%I,$1) ' ||
        'ON CONFLICT (id) DO UPDATE SET %s',
        v_table,v_table,COALESCE(v_columns,'id=EXCLUDED.id')
      );
      EXECUTE v_sql USING v_payload;
    END IF;

    INSERT INTO school_private.replication_row_revisions(table_name,row_id,revision,updated_at)
    VALUES(v_table,v_row_id,v_revision,clock_timestamp())
    ON CONFLICT(table_name,row_id) DO UPDATE
      SET revision=EXCLUDED.revision,updated_at=EXCLUDED.updated_at;

    INSERT INTO school_private.replication_applied_backup_events
      (event_id,authority_epoch,table_name,row_id,operation,row_revision,event_body)
    VALUES(v_event_id,p_authority_epoch,v_table,v_row_id,v_operation,v_revision,v_event);
    v_count := v_count+1;
  END LOOP;

  RETURN QUERY SELECT v_count,v_duplicates;
END;
$apply$;

CREATE OR REPLACE FUNCTION public.sa_replication_finish_failback(
  p_authority_epoch bigint,
  p_expected_events bigint
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, school_private
AS $finish$
DECLARE
  v_applied bigint;
  v_updated integer;
BEGIN
  IF p_expected_events < 0 THEN RAISE EXCEPTION 'Invalid expected event count'; END IF;
  SELECT count(*) INTO v_applied
  FROM school_private.replication_applied_backup_events
  WHERE authority_epoch=p_authority_epoch;
  IF v_applied <> p_expected_events THEN
    RAISE EXCEPTION 'Failback event count mismatch: expected %, applied %',p_expected_events,v_applied;
  END IF;

  IF EXISTS (SELECT 1 FROM school_private.replication_control
    WHERE id=1 AND authority_mode='primary' AND authority_epoch=p_authority_epoch+1) THEN
    RETURN true;
  END IF;

  UPDATE school_private.replication_control
  SET authority_mode='primary',authority_epoch=authority_epoch+1,updated_at=clock_timestamp()
  WHERE id=1 AND authority_mode='failback' AND authority_epoch=p_authority_epoch;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated=1;
END;
$finish$;

CREATE OR REPLACE FUNCTION public.sa_replication_failback_status(p_authority_epoch bigint)
RETURNS TABLE(authority_mode text,authority_epoch bigint,applied_events bigint)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, school_private
AS $status$
  SELECT c.authority_mode,c.authority_epoch,
    (SELECT count(*) FROM school_private.replication_applied_backup_events e
     WHERE e.authority_epoch=p_authority_epoch)
  FROM school_private.replication_control c
  WHERE c.id=1
$status$;

REVOKE ALL ON FUNCTION public.sa_replication_failback_status(bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sa_replication_failback_status(bigint) TO service_role;

REVOKE ALL ON FUNCTION public.sa_replication_begin_failback(bigint) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.sa_replication_apply_backup_batch(bigint,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.sa_replication_finish_failback(bigint,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sa_replication_begin_failback(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.sa_replication_apply_backup_batch(bigint,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.sa_replication_finish_failback(bigint,bigint) TO service_role;

COMMENT ON TABLE school_private.replication_applied_backup_events IS
  'Idempotency ledger for D1-originated events replayed to Supabase during a fenced failback.';
