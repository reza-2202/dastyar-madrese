-- Archive-first, atomic academic-year rollover.
-- Historical records are stored in JSONB before active-year tables are reset.
-- No Storage objects are deleted; their paths remain in the archive snapshot.

CREATE TABLE IF NOT EXISTS public.sa_academic_year_archives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_year text NOT NULL,
  target_year text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  snapshot jsonb NOT NULL,
  CONSTRAINT sa_academic_year_archives_year_pair_unique UNIQUE (source_year, target_year),
  CONSTRAINT sa_academic_year_archives_year_pair_check CHECK (source_year <> target_year)
);

CREATE TABLE IF NOT EXISTS public.sa_academic_year_state (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  active_year text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL
);

ALTER TABLE public.sa_academic_year_archives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sa_academic_year_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sa_academic_year_archives FROM anon, authenticated;
REVOKE ALL ON TABLE public.sa_academic_year_state FROM anon, authenticated;

COMMENT ON TABLE public.sa_academic_year_archives IS 'Manager-only JSONB archives created atomically before an academic-year rollover.';
COMMENT ON TABLE public.sa_academic_year_state IS 'Single-row marker for the active school academic year.';

-- A table-level RESET marker represents a bulk archive/truncate without
-- generating one sync event for every historical row.
ALTER TABLE public.sa_sync_changes
  DROP CONSTRAINT IF EXISTS sa_sync_changes_operation_check;
ALTER TABLE public.sa_sync_changes
  ADD CONSTRAINT sa_sync_changes_operation_check
  CHECK (operation = ANY (ARRAY['INSERT'::text, 'UPDATE'::text, 'DELETE'::text, 'RESET'::text]));


-- Preserve both the old and new class scopes on UPDATE. This is essential
-- when a student or teacher changes class during a year rollover.
CREATE OR REPLACE FUNCTION public.capture_sa_sync_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_row jsonb;
  v_old_row jsonb;
  v_record_id text;
  v_class_id text;
  v_student_id text;
  v_scope_class_ids text[] := ARRAY[]::text[];
BEGIN
  PERFORM pg_advisory_xact_lock(731927, 20261205);

  IF TG_OP = 'DELETE' THEN
    v_row := to_jsonb(OLD);
  ELSE
    v_row := to_jsonb(NEW);
    IF TG_OP = 'UPDATE' THEN
      v_old_row := to_jsonb(OLD);
      IF v_old_row IS NOT DISTINCT FROM v_row THEN
        RETURN NEW;
      END IF;
    END IF;
  END IF;

  v_record_id := v_row ->> TG_ARGV[0];

  IF v_record_id IS NOT NULL THEN
    IF jsonb_typeof(v_row -> 'class_ids') = 'array' THEN
      SELECT COALESCE(array_agg(DISTINCT value), ARRAY[]::text[])
        INTO v_scope_class_ids
      FROM jsonb_array_elements_text(v_row -> 'class_ids') AS x(value)
      WHERE NULLIF(value, '') IS NOT NULL;
    END IF;

    v_class_id := NULLIF(v_row ->> 'class_id', '');
    IF v_class_id IS NOT NULL THEN
      v_scope_class_ids := array_append(v_scope_class_ids, v_class_id);
    END IF;

    IF TG_TABLE_NAME = 'sa_classes' THEN
      v_scope_class_ids := array_append(v_scope_class_ids, v_record_id);
    END IF;

    -- Include the previous class scope on UPDATE so teachers who still hold
    -- an older class-scoped sync token also receive the move.
    IF v_old_row IS NOT NULL THEN
      IF v_old_row -> 'class_ids' IS DISTINCT FROM v_row -> 'class_ids'
         AND jsonb_typeof(v_old_row -> 'class_ids') = 'array' THEN
        SELECT COALESCE(array_agg(DISTINCT value), ARRAY[]::text[])
          INTO v_scope_class_ids
        FROM (
          SELECT unnest(v_scope_class_ids) AS value
          UNION ALL
          SELECT jsonb_array_elements_text(v_old_row -> 'class_ids')
        ) AS scopes
        WHERE NULLIF(value, '') IS NOT NULL;
      END IF;

      IF v_old_row ->> 'class_id' IS DISTINCT FROM v_row ->> 'class_id' THEN
        v_class_id := NULLIF(v_old_row ->> 'class_id', '');
        IF v_class_id IS NOT NULL THEN
          v_scope_class_ids := array_append(v_scope_class_ids, v_class_id);
        END IF;
      END IF;

      IF TG_TABLE_NAME = 'sa_classes'
         AND v_old_row ->> TG_ARGV[0] IS DISTINCT FROM v_row ->> TG_ARGV[0] THEN
        v_scope_class_ids := array_append(v_scope_class_ids, v_old_row ->> TG_ARGV[0]);
      END IF;
    END IF;

    v_student_id := NULLIF(v_row ->> 'student_id', '');
    IF v_student_id IS NOT NULL THEN
      SELECT s.class_id
        INTO v_class_id
      FROM public.sa_students AS s
      WHERE s.id = v_student_id
      LIMIT 1;
      IF v_class_id IS NOT NULL THEN
        v_scope_class_ids := array_append(v_scope_class_ids, v_class_id);
      END IF;
    END IF;

    SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::text[])
      INTO v_scope_class_ids
    FROM unnest(v_scope_class_ids) AS u(x)
    WHERE NULLIF(x, '') IS NOT NULL;

    INSERT INTO public.sa_sync_changes
      (table_name, record_id, operation, scope_class_ids)
    VALUES
      (TG_TABLE_NAME, v_record_id, TG_OP, v_scope_class_ids);
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$function$;

-- Reject stale offline writes that still reference a class ID removed by rollover.
-- This prevents an old teacher-device queue from silently repopulating the new year.
CREATE OR REPLACE FUNCTION public.guard_sa_current_class_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_class_id text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.sa_academic_year_state WHERE id = 1) THEN
    RETURN NEW;
  END IF;
  v_class_id := NULLIF(to_jsonb(NEW) ->> 'class_id', '');
  IF v_class_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.sa_classes AS c WHERE c.id = v_class_id) THEN
    RAISE EXCEPTION 'STALE_CLASS_ID_AFTER_ACADEMIC_YEAR_ROLLOVER:%', v_class_id
      USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.guard_sa_score_rollover_timestamp()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_rollover_at timestamptz;
BEGIN
  SELECT updated_at INTO v_rollover_at
  FROM public.sa_academic_year_state
  WHERE id = 1;

  IF NEW.updated_at IS NULL THEN
    NEW.updated_at := now();
  END IF;

  IF v_rollover_at IS NOT NULL AND NEW.updated_at < v_rollover_at THEN
    RAISE EXCEPTION 'STALE_SCORE_RECORD_FROM_PREVIOUS_ACADEMIC_YEAR'
      USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sa_rollover_school_year(
  p_token text,
  p_current_year text,
  p_new_year text,
  p_new_classes jsonb,
  p_student_class_map jsonb,
  p_teacher_sync_confirmed boolean,
  p_backup_created_at timestamptz,
  p_backup_complete boolean,
  p_graduated_student_ids text[] DEFAULT ARRAY[]::text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_role text;
  v_username text;
  v_active_year text;
  v_old_class_ids text[] := ARRAY[]::text[];
  v_new_class_ids text[] := ARRAY[]::text[];
  v_scope_class_ids text[] := ARRAY[]::text[];
  v_graduates text[] := COALESCE(p_graduated_student_ids, ARRAY[]::text[]);
  v_snapshot jsonb;
  v_summary jsonb;
  v_archive_id uuid;
  v_total_students integer := 0;
  v_mapped_students integer := 0;
  v_extra_students integer := 0;
  v_missing_students integer := 0;
  v_invalid_graduates integer := 0;
  v_duplicate_classes integer := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(731927, 20261206);

  IF NULLIF(p_token, '') IS NULL THEN
    RAISE EXCEPTION 'SCHOOL_YEAR_MANAGER_TOKEN_REQUIRED' USING ERRCODE = '28000';
  END IF;

  SELECT lower(t.role), t.username
    INTO v_role, v_username
  FROM public.sa_student_photo_tokens AS t
  WHERE t.token = p_token
    AND t.expires_at > now()
  ORDER BY t.created_at DESC
  LIMIT 1;

  IF v_role IS NULL OR v_role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'SCHOOL_YEAR_MANAGER_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(trim(p_current_year), '') IS NULL
     OR NULLIF(trim(p_new_year), '') IS NULL
     OR trim(p_current_year) = trim(p_new_year) THEN
    RAISE EXCEPTION 'CURRENT_AND_NEW_ACADEMIC_YEAR_REQUIRED' USING ERRCODE = '22023';
  END IF;

  IF p_teacher_sync_confirmed IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'ALL_TEACHER_DEVICES_MUST_BE_SYNCED_BEFORE_ROLLOVER' USING ERRCODE = '22023';
  END IF;

  IF p_backup_complete IS DISTINCT FROM TRUE
     OR p_backup_created_at IS NULL
     OR p_backup_created_at > now() + interval '5 minutes'
     OR p_backup_created_at < now() - interval '24 hours' THEN
    RAISE EXCEPTION 'A_COMPLETE_BACKUP_FROM_THE_LAST_24_HOURS_IS_REQUIRED' USING ERRCODE = '22023';
  END IF;

  IF jsonb_typeof(p_new_classes) <> 'array'
     OR jsonb_array_length(p_new_classes) = 0
     OR jsonb_typeof(p_student_class_map) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_ACADEMIC_YEAR_PLAN' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_new_classes) AS x(value)
    WHERE NULLIF(x.value ->> 'id', '') IS NULL
       OR NULLIF(x.value ->> 'label', '') IS NULL
       OR NULLIF(x.value ->> 'grade', '') IS NULL
  ) THEN
    RAISE EXCEPTION 'NEW_CLASS_ID_LABEL_GRADE_REQUIRED' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(array_agg(c.id), ARRAY[]::text[])
    INTO v_old_class_ids
  FROM public.sa_classes AS c;

  SELECT COALESCE(array_agg(x.value ->> 'id'), ARRAY[]::text[])
    INTO v_new_class_ids
  FROM jsonb_array_elements(p_new_classes) AS x(value);

  SELECT count(*) - count(DISTINCT x.value ->> 'id')
    INTO v_duplicate_classes
  FROM jsonb_array_elements(p_new_classes) AS x(value);

  IF v_duplicate_classes > 0 THEN
    RAISE EXCEPTION 'DUPLICATE_NEW_CLASS_IDS' USING ERRCODE = '22023';
  END IF;

  IF v_new_class_ids && v_old_class_ids THEN
    RAISE EXCEPTION 'NEW_CLASS_IDS_MUST_BE_FRESH' USING ERRCODE = '22023';
  END IF;

  SELECT count(*) INTO v_total_students FROM public.sa_students;

  SELECT count(*)
    INTO v_missing_students
  FROM public.sa_students AS s
  WHERE NOT (p_student_class_map ? s.id)
    AND NOT (s.id = ANY(v_graduates));

  IF v_missing_students > 0 THEN
    RAISE EXCEPTION 'STUDENTS_WITHOUT_NEXT_CLASS:%', v_missing_students USING ERRCODE = '22023';
  END IF;

  SELECT count(*)
    INTO v_extra_students
  FROM jsonb_object_keys(p_student_class_map) AS k(student_id)
  LEFT JOIN public.sa_students AS s ON s.id = k.student_id
  WHERE s.id IS NULL;

  IF v_extra_students > 0 THEN
    RAISE EXCEPTION 'UNKNOWN_STUDENT_IDS_IN_PLAN:%', v_extra_students USING ERRCODE = '22023';
  END IF;

  SELECT count(*)
    INTO v_extra_students
  FROM jsonb_each_text(p_student_class_map) AS e(student_id, class_id)
  WHERE NOT (e.class_id = ANY(v_new_class_ids));

  IF v_extra_students > 0 THEN
    RAISE EXCEPTION 'STUDENT_MAP_REFERENCES_UNKNOWN_NEW_CLASS:%', v_extra_students USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(v_graduates) AS g(student_id)
    WHERE p_student_class_map ? g.student_id
  ) THEN
    RAISE EXCEPTION 'GRADUATED_STUDENTS_CANNOT_HAVE_NEXT_CLASS' USING ERRCODE = '22023';
  END IF;

  SELECT count(*)
    INTO v_invalid_graduates
  FROM unnest(v_graduates) AS g(student_id)
  LEFT JOIN public.sa_students AS s ON s.id = g.student_id
  LEFT JOIN public.sa_classes AS c ON c.id = s.class_id
  WHERE s.id IS NULL
     OR lower(COALESCE(c.grade, '')) NOT IN ('ششم', '۶', '6', 'پایه ششم');

  IF v_invalid_graduates > 0 THEN
    RAISE EXCEPTION 'ONLY_EXISTING_GRADE_SIX_STUDENTS_CAN_GRADUATE:%', v_invalid_graduates USING ERRCODE = '22023';
  END IF;

  SELECT active_year
    INTO v_active_year
  FROM public.sa_academic_year_state
  WHERE id = 1
  FOR UPDATE;

  IF v_active_year IS NULL THEN
    INSERT INTO public.sa_academic_year_state(id, active_year, updated_by)
    VALUES (1, trim(p_current_year), v_username)
    ON CONFLICT (id) DO NOTHING;
  ELSIF v_active_year <> trim(p_current_year) THEN
    RAISE EXCEPTION 'ACTIVE_YEAR_MISMATCH:%', v_active_year USING ERRCODE = '22023';
  END IF;

  -- This snapshot is the recovery point. It is committed in the same
  -- transaction as the rollover, so either both happen or neither happens.
  v_snapshot := jsonb_build_object(
    'format', 'dastyar-academic-year-archive',
    'format_version', 1,
    'source_year', trim(p_current_year),
    'target_year', trim(p_new_year),
    'created_at', now(),
    'tables', jsonb_build_object(
      'sa_classes', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.sa_classes AS t), '[]'::jsonb),
      'sa_students', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.sa_students AS t), '[]'::jsonb),
      'sa_users', COALESCE((SELECT jsonb_agg(to_jsonb(t) - 'password') FROM public.sa_users AS t), '[]'::jsonb),
      'sa_attendance', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.sa_attendance AS t), '[]'::jsonb),
      'sa_scores', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.sa_scores AS t), '[]'::jsonb),
      'sa_competencies', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.sa_competencies AS t), '[]'::jsonb),
      'sa_activities', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.sa_activities AS t), '[]'::jsonb),
      'sa_evaluations', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.sa_evaluations AS t), '[]'::jsonb),
      'sa_documents', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.sa_documents AS t), '[]'::jsonb),
      'sa_discipline', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.sa_discipline AS t), '[]'::jsonb),
      'sa_finance', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.sa_finance AS t), '[]'::jsonb),
      'sa_weekly_schedules', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.sa_weekly_schedules AS t), '[]'::jsonb),
      'sa_achievements', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.sa_achievements AS t), '[]'::jsonb),
      'sa_student_guidance', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.sa_student_guidance AS t), '[]'::jsonb),
      'sa_homework_tasks', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.sa_homework_tasks AS t), '[]'::jsonb),
      'sa_homework_feedback', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.sa_homework_feedback AS t), '[]'::jsonb),
      'sa_class_homework', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.sa_class_homework AS t), '[]'::jsonb),
      'sa_class_homework_feedback', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.sa_class_homework_feedback AS t), '[]'::jsonb)
    )
  );

  SELECT count(*) INTO v_mapped_students FROM jsonb_object_keys(p_student_class_map);

  v_summary := jsonb_build_object(
    'students', v_total_students,
    'students_mapped', v_mapped_students,
    'students_graduated', cardinality(v_graduates),
    'old_classes', cardinality(v_old_class_ids),
    'new_classes', cardinality(v_new_class_ids),
    'attendance_records', jsonb_array_length(v_snapshot #> '{tables,sa_attendance}'),
    'assessment_records', jsonb_array_length(v_snapshot #> '{tables,sa_evaluations}'),
    'document_records', jsonb_array_length(v_snapshot #> '{tables,sa_documents}'),
    'competencies_preserved', true
  );

  INSERT INTO public.sa_academic_year_archives(source_year, target_year, created_by, summary, snapshot)
  VALUES (trim(p_current_year), trim(p_new_year), v_username, v_summary, v_snapshot)
  RETURNING id INTO v_archive_id;

  -- Insert fresh class rows first to satisfy sa_students.class_id foreign key.
  INSERT INTO public.sa_classes(id, label, grade, section, teacher_name, teacher_user)
  SELECT x.id, x.label, x.grade, x.section, COALESCE(x.teacher_name, ''), COALESCE(x.teacher_user, '')
  FROM jsonb_to_recordset(p_new_classes) AS x(
    id text, label text, grade text, section text, teacher_name text, teacher_user text
  );

  UPDATE public.sa_students AS s
  SET class_id = p_student_class_map ->> s.id
  WHERE p_student_class_map ? s.id;

  DELETE FROM public.sa_students
  WHERE id = ANY(v_graduates);

  DELETE FROM public.sa_classes
  WHERE id = ANY(v_old_class_ids);

  -- Carry teacher assignments forward with their promoted classes.
  UPDATE public.sa_users AS u
  SET class_ids = COALESCE((
    SELECT array_agg(c.id ORDER BY c.grade, c.section)
    FROM public.sa_classes AS c
    WHERE NULLIF(c.teacher_user, '') IS NOT NULL
      AND (
        lower(c.teacher_user) = lower(u.username)
        OR lower(c.teacher_user) = lower(COALESCE(u.full_name, ''))
      )
  ), ARRAY[]::text[])
  WHERE lower(COALESCE(u.role, '')) IN ('teacher', 'معلم');

  -- Keep active sessions usable after the class IDs change.
  UPDATE public.sa_student_photo_tokens AS t
  SET class_ids = COALESCE(u.class_ids, ARRAY[]::text[])
  FROM public.sa_users AS u
  WHERE t.role = 'teacher'
    AND t.user_id = u.id
    AND t.expires_at > now();

  UPDATE public.sa_shared_inbox_tokens AS t
  SET class_ids = to_jsonb(COALESCE(u.class_ids, ARRAY[]::text[])),
      class_names = COALESCE((
        SELECT jsonb_agg(c.label ORDER BY c.grade, c.section)
        FROM public.sa_classes AS c
        WHERE c.id = ANY(COALESCE(u.class_ids, ARRAY[]::text[]))
      ), '[]'::jsonb)
  FROM public.sa_users AS u
  WHERE t.role = 'teacher'
    AND t.teacher_username = u.username
    AND t.active = true;

  -- TRUNCATE is transactional and avoids creating thousands of row-level
  -- DELETE events. Child and parent homework tables are truncated together.
  TRUNCATE TABLE
    public.sa_class_homework_feedback,
    public.sa_class_homework,
    public.sa_homework_feedback,
    public.sa_homework_tasks,
    public.sa_attendance,
    public.sa_scores,
    public.sa_activities,
    public.sa_evaluations,
    public.sa_documents,
    public.sa_discipline,
    public.sa_finance,
    public.sa_weekly_schedules,
    public.sa_achievements,
    public.sa_student_guidance;

  v_scope_class_ids := COALESCE(v_old_class_ids, ARRAY[]::text[]) || COALESCE(v_new_class_ids, ARRAY[]::text[]);

  INSERT INTO public.sa_sync_changes(table_name, record_id, operation, scope_class_ids)
  SELECT x.table_name, '*', 'RESET', v_scope_class_ids
  FROM unnest(ARRAY[
    'sa_attendance',
    'sa_scores',
    'sa_activities',
    'sa_evaluations',
    'sa_documents',
    'sa_discipline',
    'sa_finance',
    'sa_weekly_schedules',
    'sa_achievements',
    'sa_student_guidance',
    'sa_homework_tasks',
    'sa_homework_feedback',
    'sa_class_homework',
    'sa_class_homework_feedback'
  ]::text[]) AS x(table_name);

  UPDATE public.sa_academic_year_state
  SET active_year = trim(p_new_year),
      updated_at = now(),
      updated_by = v_username
  WHERE id = 1;

  RETURN jsonb_build_object(
    'ok', true,
    'archive_id', v_archive_id,
    'source_year', trim(p_current_year),
    'target_year', trim(p_new_year),
    'summary', v_summary,
    'message', 'Academic year rollover completed atomically; previous records are archived.'
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.sa_get_academic_year_state(p_token text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_role text;
  v_year text;
BEGIN
  SELECT lower(role) INTO v_role
  FROM public.sa_student_photo_tokens
  WHERE token = p_token AND expires_at > now()
  ORDER BY created_at DESC
  LIMIT 1;
  IF v_role IS NULL OR v_role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'SCHOOL_YEAR_MANAGER_REQUIRED' USING ERRCODE = '42501';
  END IF;
  SELECT active_year INTO v_year FROM public.sa_academic_year_state WHERE id = 1;
  RETURN v_year;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sa_list_academic_year_archives(p_token text)
RETURNS TABLE(
  id uuid,
  source_year text,
  target_year text,
  created_at timestamptz,
  created_by text,
  summary jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_role text;
BEGIN
  SELECT lower(role) INTO v_role
  FROM public.sa_student_photo_tokens
  WHERE token = p_token AND expires_at > now()
  ORDER BY created_at DESC
  LIMIT 1;
  IF v_role IS NULL OR v_role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'SCHOOL_YEAR_MANAGER_REQUIRED' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT a.id, a.source_year, a.target_year, a.created_at, a.created_by, a.summary
  FROM public.sa_academic_year_archives AS a
  ORDER BY a.created_at DESC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sa_get_academic_year_archive(p_token text, p_archive_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_role text;
  v_snapshot jsonb;
BEGIN
  SELECT lower(role) INTO v_role
  FROM public.sa_student_photo_tokens
  WHERE token = p_token AND expires_at > now()
  ORDER BY created_at DESC
  LIMIT 1;
  IF v_role IS NULL OR v_role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'SCHOOL_YEAR_MANAGER_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT snapshot INTO v_snapshot
  FROM public.sa_academic_year_archives
  WHERE id = p_archive_id;

  IF v_snapshot IS NULL THEN
    RAISE EXCEPTION 'ACADEMIC_YEAR_ARCHIVE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  RETURN v_snapshot;
END;
$function$;


-- Apply the stale-class guard to every active-year table that stores class_id.
DROP TRIGGER IF EXISTS sa_guard_sa_attendance_class_id ON public.sa_attendance;
CREATE TRIGGER sa_guard_sa_attendance_class_id BEFORE INSERT OR UPDATE OF class_id ON public.sa_attendance FOR EACH ROW EXECUTE FUNCTION public.guard_sa_current_class_id();
DROP TRIGGER IF EXISTS sa_guard_sa_activities_class_id ON public.sa_activities;
CREATE TRIGGER sa_guard_sa_activities_class_id BEFORE INSERT OR UPDATE OF class_id ON public.sa_activities FOR EACH ROW EXECUTE FUNCTION public.guard_sa_current_class_id();
DROP TRIGGER IF EXISTS sa_guard_sa_evaluations_class_id ON public.sa_evaluations;
CREATE TRIGGER sa_guard_sa_evaluations_class_id BEFORE INSERT OR UPDATE OF class_id ON public.sa_evaluations FOR EACH ROW EXECUTE FUNCTION public.guard_sa_current_class_id();
DROP TRIGGER IF EXISTS sa_guard_sa_documents_class_id ON public.sa_documents;
CREATE TRIGGER sa_guard_sa_documents_class_id BEFORE INSERT OR UPDATE OF class_id ON public.sa_documents FOR EACH ROW EXECUTE FUNCTION public.guard_sa_current_class_id();
DROP TRIGGER IF EXISTS sa_guard_sa_discipline_class_id ON public.sa_discipline;
CREATE TRIGGER sa_guard_sa_discipline_class_id BEFORE INSERT OR UPDATE OF class_id ON public.sa_discipline FOR EACH ROW EXECUTE FUNCTION public.guard_sa_current_class_id();
DROP TRIGGER IF EXISTS sa_guard_sa_finance_class_id ON public.sa_finance;
CREATE TRIGGER sa_guard_sa_finance_class_id BEFORE INSERT OR UPDATE OF class_id ON public.sa_finance FOR EACH ROW EXECUTE FUNCTION public.guard_sa_current_class_id();
DROP TRIGGER IF EXISTS sa_guard_sa_weekly_schedules_class_id ON public.sa_weekly_schedules;
CREATE TRIGGER sa_guard_sa_weekly_schedules_class_id BEFORE INSERT OR UPDATE OF class_id ON public.sa_weekly_schedules FOR EACH ROW EXECUTE FUNCTION public.guard_sa_current_class_id();
DROP TRIGGER IF EXISTS sa_guard_sa_achievements_class_id ON public.sa_achievements;
CREATE TRIGGER sa_guard_sa_achievements_class_id BEFORE INSERT OR UPDATE OF class_id ON public.sa_achievements FOR EACH ROW EXECUTE FUNCTION public.guard_sa_current_class_id();
DROP TRIGGER IF EXISTS sa_guard_sa_student_guidance_class_id ON public.sa_student_guidance;
CREATE TRIGGER sa_guard_sa_student_guidance_class_id BEFORE INSERT OR UPDATE OF class_id ON public.sa_student_guidance FOR EACH ROW EXECUTE FUNCTION public.guard_sa_current_class_id();
DROP TRIGGER IF EXISTS sa_guard_sa_homework_tasks_class_id ON public.sa_homework_tasks;
CREATE TRIGGER sa_guard_sa_homework_tasks_class_id BEFORE INSERT OR UPDATE OF class_id ON public.sa_homework_tasks FOR EACH ROW EXECUTE FUNCTION public.guard_sa_current_class_id();
DROP TRIGGER IF EXISTS sa_guard_sa_homework_feedback_class_id ON public.sa_homework_feedback;
CREATE TRIGGER sa_guard_sa_homework_feedback_class_id BEFORE INSERT OR UPDATE OF class_id ON public.sa_homework_feedback FOR EACH ROW EXECUTE FUNCTION public.guard_sa_current_class_id();
DROP TRIGGER IF EXISTS sa_guard_sa_class_homework_class_id ON public.sa_class_homework;
CREATE TRIGGER sa_guard_sa_class_homework_class_id BEFORE INSERT OR UPDATE OF class_id ON public.sa_class_homework FOR EACH ROW EXECUTE FUNCTION public.guard_sa_current_class_id();
DROP TRIGGER IF EXISTS sa_guard_sa_class_homework_feedback_class_id ON public.sa_class_homework_feedback;
CREATE TRIGGER sa_guard_sa_class_homework_feedback_class_id BEFORE INSERT OR UPDATE OF class_id ON public.sa_class_homework_feedback FOR EACH ROW EXECUTE FUNCTION public.guard_sa_current_class_id();

DROP TRIGGER IF EXISTS sa_guard_scores_rollover_timestamp ON public.sa_scores;
CREATE TRIGGER sa_guard_scores_rollover_timestamp BEFORE INSERT OR UPDATE ON public.sa_scores FOR EACH ROW EXECUTE FUNCTION public.guard_sa_score_rollover_timestamp();

REVOKE ALL ON FUNCTION public.guard_sa_current_class_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.guard_sa_score_rollover_timestamp() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sa_rollover_school_year(text, text, text, jsonb, jsonb, boolean, timestamptz, boolean, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sa_get_academic_year_state(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sa_list_academic_year_archives(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sa_get_academic_year_archive(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sa_rollover_school_year(text, text, text, jsonb, jsonb, boolean, timestamptz, boolean, text[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sa_get_academic_year_state(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sa_list_academic_year_archives(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sa_get_academic_year_archive(text, uuid) TO anon, authenticated;
