-- Transactional source-side outbox for the school Supabase -> standby D1 replication.
-- Install only after review and during a controlled maintenance window.
-- No public/anon/authenticated access is granted to the outbox or its payloads.

CREATE SCHEMA IF NOT EXISTS school_private;

REVOKE ALL ON SCHEMA school_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA school_private TO service_role;

CREATE TABLE IF NOT EXISTS school_private.replication_row_revisions (
  table_name text NOT NULL,
  row_id text NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (table_name, row_id)
);

CREATE TABLE IF NOT EXISTS school_private.replication_outbox (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id text NOT NULL DEFAULT 'supabase-school-primary',
  table_name text NOT NULL,
  row_id text NOT NULL,
  operation text NOT NULL CHECK (operation IN ('insert','update','delete')),
  row_revision bigint NOT NULL CHECK (row_revision > 0),
  schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version = 1),
  authority_epoch bigint NOT NULL DEFAULT 1 CHECK (authority_epoch > 0),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  payload jsonb,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  locked_until timestamptz,
  lock_token uuid,
  delivered_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((operation = 'delete' AND payload IS NULL) OR
         (operation IN ('insert','update') AND jsonb_typeof(payload) = 'object'))
);

CREATE INDEX IF NOT EXISTS replication_outbox_pending_idx
  ON school_private.replication_outbox(next_attempt_at, created_at)
  WHERE delivered_at IS NULL;

CREATE INDEX IF NOT EXISTS replication_outbox_row_revision_idx
  ON school_private.replication_outbox(table_name, row_id, row_revision);

ALTER TABLE school_private.replication_row_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_private.replication_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA school_private FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA school_private FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA school_private TO service_role;

-- The trigger runs in the caller's transaction. A business-row write and its
-- outbox event either commit together or both roll back.
CREATE OR REPLACE FUNCTION school_private.strip_sensitive_jsonb(p_value jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, school_private
AS $strip$
DECLARE
  v_result jsonb;
BEGIN
  CASE jsonb_typeof(p_value)
    WHEN 'object' THEN
      SELECT COALESCE(jsonb_object_agg(key, school_private.strip_sensitive_jsonb(value)), '{}'::jsonb)
      INTO v_result
      FROM jsonb_each(p_value)
      WHERE key !~* '(password|token|secret|authorization|credential|service[_-]?role|api[_-]?key)';
      RETURN v_result;
    WHEN 'array' THEN
      SELECT COALESCE(jsonb_agg(school_private.strip_sensitive_jsonb(value)), '[]'::jsonb)
      INTO v_result
      FROM jsonb_array_elements(p_value);
      RETURN v_result;
    ELSE
      RETURN p_value;
  END CASE;
END;
$strip$;

REVOKE ALL ON FUNCTION school_private.strip_sensitive_jsonb(jsonb) FROM PUBLIC, anon, authenticated;

-- Explicit, table-specific projection. Never serialize whole source rows.
CREATE OR REPLACE FUNCTION school_private.replication_structured_payload(p_table text, p_row jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, school_private
AS $payload$
DECLARE
  v_columns text[];
  v_result jsonb;
BEGIN
  v_columns := CASE p_table
    WHEN 'sa_achievements' THEN ARRAY['id','student_id','class_id','kind','status','title','category','reason','source_section','source_record_id','created_by','created_by_username','created_role','target_teacher_username','reviewed_by','reviewed_at','decision_text','award_type','medal_level','created_at','updated_at','date','manager_hidden','manager_hidden_by','manager_hidden_at']
    WHEN 'sa_activities' THEN ARRAY['id','student_id','class_id','type','subject','weekday','date','level','notes','recorded_by','created_at','score','teacher_group']
    WHEN 'sa_attendance' THEN ARRAY['id','student_id','class_id','date','status','recorded_by','created_at','weekday','notice_approved','notice_approved_by','notice_approved_at']
    WHEN 'sa_class_homework' THEN ARRAY['id','class_id','class_name','title','items','assigned_by','assigned_username','assigned_at','due_date','active','created_at','updated_at']
    WHEN 'sa_class_homework_feedback' THEN ARRAY['id','task_id','class_id','student_id','status','comment','teacher_username','teacher_name','created_at']
    WHEN 'sa_classes' THEN ARRAY['id','label','grade','section','teacher_name','teacher_user']
    WHEN 'sa_competencies' THEN ARRAY['id','student_id','name','level']
    WHEN 'sa_discipline' THEN ARRAY['id','student_id','class_id','date','weekday','details','created_by','created_role','status','approved_by','approved_at','decision_text','created_at','category','feedback','invite_date','invite_time']
    WHEN 'sa_evaluations' THEN ARRAY['id','student_id','class_id','month','subject','weekday','date','score','level','notes','recorded_by','created_at']
    WHEN 'sa_homework_feedback' THEN ARRAY['id','task_id','student_id','class_id','status','comment','next_step','teacher_username','teacher_name','created_at']
    WHEN 'sa_homework_tasks' THEN ARRAY['id','guidance_id','student_id','class_id','source_type','source_id','subject','homework','guidance','duration','assigned_by','assigned_role','assigned_at','due_date','active','created_at','updated_at','completed_at','completed_by','completed_role']
    WHEN 'sa_messages' THEN ARRAY['id','sender_name','sender_username','sender_role','message_text','created_at','kind','recipient_usernames','class_ids','class_labels','share_enabled','read_by','from_user','to_user','body']
    WHEN 'sa_scores' THEN ARRAY['id','student_id','subject','score','level','updated_at']
    WHEN 'sa_student_guidance' THEN ARRAY['id','student_id','class_id','source_type','source_id','month','subject','guidance','homework','duration','created_by','created_role','created_at','updated_at']
    WHEN 'sa_students' THEN ARRAY['id','first_name','last_name','code','class_id','father_name','created_at','nationality','birth_date']
    WHEN 'sa_users' THEN ARRAY['id','username','full_name','role','class_ids','created_at']
    WHEN 'sa_weekly_schedules' THEN ARRAY['id','class_id','owner','owner_name','updated_at','slots','created_at']
    WHEN 'profiles' THEN ARRAY['id','full_name','role','class_name','created_at']
    WHEN 'teacher_entries' THEN ARRAY['id','teacher_id','entry_type','entry_date','student_name','subject','details','created_at']
    ELSE NULL
  END;
  IF v_columns IS NULL THEN
    RAISE EXCEPTION 'Table is outside structured replication scope: %', p_table;
  END IF;
  SELECT COALESCE(jsonb_object_agg(key, school_private.strip_structured_jsonb(value)), '{}'::jsonb)
    INTO v_result
  FROM jsonb_each(COALESCE(p_row, '{}'::jsonb))
  WHERE key = ANY(v_columns);
  IF p_table = 'teacher_entries' AND p_row ? 'id' THEN
    v_result := jsonb_set(v_result, '{id}', to_jsonb(p_row ->> 'id'), true);
  END IF;
  RETURN v_result;
END;
$payload$;

CREATE OR REPLACE FUNCTION school_private.strip_structured_jsonb(p_value jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, school_private
AS $structured$
DECLARE v_result jsonb;
BEGIN
  CASE jsonb_typeof(p_value)
    WHEN 'object' THEN
      SELECT COALESCE(jsonb_object_agg(key, school_private.strip_structured_jsonb(value)), '{}'::jsonb)
      INTO v_result
      FROM jsonb_each(p_value)
      WHERE key !~* '(password|token|secret|authorization|credential|service[_-]?role|api[_-]?key|photo|image|certificate|file|storage|audio|video|media|attachment|path|url)';
      RETURN v_result;
    WHEN 'array' THEN
      SELECT COALESCE(jsonb_agg(school_private.strip_structured_jsonb(value)), '[]'::jsonb)
      INTO v_result
      FROM jsonb_array_elements(p_value);
      RETURN v_result;
    ELSE
      RETURN p_value;
  END CASE;
END;
$structured$;

REVOKE ALL ON FUNCTION school_private.replication_structured_payload(text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION school_private.strip_structured_jsonb(jsonb) FROM PUBLIC, anon, authenticated;


CREATE OR REPLACE FUNCTION school_private.capture_replication_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, school_private
AS $$
DECLARE
  v_row jsonb;
  v_row_id text;
  v_operation text;
  v_payload jsonb;
  v_revision bigint;
BEGIN
  IF TG_OP = 'UPDATE' AND to_jsonb(OLD) = to_jsonb(NEW) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_row := to_jsonb(OLD);
    v_operation := 'delete';
  ELSE
    v_row := to_jsonb(NEW);
    v_operation := lower(TG_OP);
  END IF;

  v_row_id := v_row ->> 'id';
  IF v_row_id IS NULL OR v_row_id = '' THEN
    RAISE EXCEPTION 'Replication requires a stable id for %.%', TG_TABLE_SCHEMA, TG_TABLE_NAME;
  END IF;

  -- Never copy the legacy plaintext teacher password or credential-like fields.
  -- This is a data safety boundary, not the long-term authentication design.
  v_payload := CASE WHEN v_operation = 'delete' THEN NULL ELSE
    school_private.replication_structured_payload(TG_TABLE_NAME, v_row)
  END;

  INSERT INTO school_private.replication_row_revisions(table_name,row_id,revision,updated_at)
  VALUES (TG_TABLE_NAME, v_row_id, 1, clock_timestamp())
  ON CONFLICT (table_name,row_id) DO UPDATE
    SET revision = school_private.replication_row_revisions.revision + 1,
        updated_at = clock_timestamp()
  RETURNING revision INTO v_revision;

  INSERT INTO school_private.replication_outbox
    (table_name,row_id,operation,row_revision,schema_version,authority_epoch,occurred_at,payload)
  VALUES
    (TG_TABLE_NAME,v_row_id,v_operation,v_revision,1,1,clock_timestamp(),v_payload);

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION school_private.capture_replication_change() FROM PUBLIC, anon, authenticated;

-- Only operational tables needed by the teacher/manager school application.
-- Credential/token/bootstrap tables and parent portal bearer-token packages
-- are deliberately excluded from this first replication scope.
DO $$
DECLARE
  v_table text;
  v_tables text[] := ARRAY[
    'profiles',
    'sa_achievements','sa_activities','sa_attendance','sa_class_homework',
    'sa_class_homework_feedback','sa_classes','sa_competencies','sa_discipline',
    'sa_evaluations','sa_homework_feedback','sa_homework_tasks','sa_messages',
    'sa_scores','sa_student_guidance','sa_students','sa_users',
    'sa_weekly_schedules','teacher_entries'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    IF to_regclass(format('public.%I', v_table)) IS NULL THEN
      RAISE EXCEPTION 'Required replication source table public.% is missing', v_table;
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS school_replication_capture ON public.%I', v_table);
    EXECUTE format(
      'CREATE TRIGGER school_replication_capture AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION school_private.capture_replication_change()',
      v_table
    );
  END LOOP;
END;
$$;

-- Claim a small batch using SKIP LOCKED so concurrent dispatchers never lease
-- the same event. Lock tokens fence late acknowledgements.
CREATE OR REPLACE FUNCTION public.sa_replication_claim_batch(p_limit integer DEFAULT 50)
RETURNS TABLE (
  event_id uuid, source_id text, table_name text, row_id text, operation text,
  row_revision bigint, schema_version integer, authority_epoch bigint,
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
    ORDER BY o.created_at, o.event_id
    FOR UPDATE SKIP LOCKED
    LIMIT p_limit
  )
  UPDATE school_private.replication_outbox o
  SET lock_token = gen_random_uuid(),
      locked_until = clock_timestamp() + interval '90 seconds',
      attempts = o.attempts + 1
  FROM candidates c
  WHERE o.event_id = c.event_id
  RETURNING o.event_id,o.source_id,o.table_name,o.row_id,o.operation,o.row_revision,
            o.schema_version,o.authority_epoch,o.occurred_at,o.payload,o.lock_token;
END;
$$;

CREATE OR REPLACE FUNCTION public.sa_replication_ack_batch(
  p_event_ids uuid[],
  p_lock_tokens uuid[],
  p_success boolean,
  p_error text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, school_private
AS $$
DECLARE
  v_count integer;
BEGIN
  IF p_event_ids IS NULL OR p_lock_tokens IS NULL OR
     cardinality(p_event_ids) = 0 OR cardinality(p_event_ids) <> cardinality(p_lock_tokens) OR
     cardinality(p_event_ids) > 100 THEN
    RAISE EXCEPTION 'Invalid acknowledgement batch';
  END IF;

  IF p_success THEN
    UPDATE school_private.replication_outbox o
    SET delivered_at = clock_timestamp(), locked_until = NULL, lock_token = NULL, last_error = NULL
    FROM unnest(p_event_ids,p_lock_tokens) AS x(event_id,lock_token)
    WHERE o.event_id = x.event_id AND o.lock_token = x.lock_token
      AND o.delivered_at IS NULL;
  ELSE
    UPDATE school_private.replication_outbox o
    SET next_attempt_at = clock_timestamp() +
          make_interval(secs => LEAST(3600, (5 * power(2, LEAST(o.attempts, 9)))::integer)),
        locked_until = NULL, lock_token = NULL,
        last_error = left(COALESCE(p_error,'replication delivery failed'),500)
    FROM unnest(p_event_ids,p_lock_tokens) AS x(event_id,lock_token)
    WHERE o.event_id = x.event_id AND o.lock_token = x.lock_token
      AND o.delivered_at IS NULL;
  END IF;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.sa_replication_claim_batch(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sa_replication_ack_batch(uuid[],uuid[],boolean,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sa_replication_claim_batch(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.sa_replication_ack_batch(uuid[],uuid[],boolean,text) TO service_role;

COMMENT ON SCHEMA school_private IS 'Private transactional replication outbox; never expose through the public Data API.';
COMMENT ON TABLE school_private.replication_outbox IS 'Transactional primary-to-standby replication queue. Contains school records; service_role only.';
