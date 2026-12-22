-- Preserve both sides of class moves in the incremental-sync journal.
-- The prior trigger derived scope only from NEW (or OLD on DELETE), so a row
-- moved between classes could be invisible to the teacher of its former class.
-- This replacement also retains the old class scope when related rows are updated.
CREATE OR REPLACE FUNCTION public.capture_sa_sync_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_row jsonb;
  v_record_id text;
  v_student_id text;
  v_student_class_id text;
  v_scope_class_ids text[] := ARRAY[]::text[];
  v_event_row jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(731927, 20261205);

  IF TG_OP = 'UPDATE' AND to_jsonb(OLD) IS NOT DISTINCT FROM to_jsonb(NEW) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_row := to_jsonb(OLD);
  ELSE
    v_row := to_jsonb(NEW);
  END IF;

  v_record_id := v_row ->> TG_ARGV[0];

  IF v_record_id IS NOT NULL THEN
    -- INSERT: NEW; DELETE: OLD; UPDATE: union OLD + NEW so class changes
    -- notify both the teacher losing the row and the teacher receiving it.
    FOR v_event_row IN
      SELECT value
      FROM jsonb_array_elements(
        CASE
          WHEN TG_OP = 'UPDATE' THEN jsonb_build_array(to_jsonb(OLD), to_jsonb(NEW))
          WHEN TG_OP = 'DELETE' THEN jsonb_build_array(to_jsonb(OLD))
          ELSE jsonb_build_array(to_jsonb(NEW))
        END
      )
    LOOP
      IF jsonb_typeof(v_event_row -> 'class_ids') = 'array' THEN
        SELECT v_scope_class_ids || COALESCE(array_agg(DISTINCT value), ARRAY[]::text[])
          INTO v_scope_class_ids
        FROM jsonb_array_elements_text(v_event_row -> 'class_ids') AS x(value)
        WHERE NULLIF(value, '') IS NOT NULL;
      END IF;

      IF NULLIF(v_event_row ->> 'class_id', '') IS NOT NULL THEN
        v_scope_class_ids := array_append(v_scope_class_ids, v_event_row ->> 'class_id');
      END IF;

      IF TG_TABLE_NAME = 'sa_classes' AND NULLIF(v_event_row ->> TG_ARGV[0], '') IS NOT NULL THEN
        v_scope_class_ids := array_append(v_scope_class_ids, v_event_row ->> TG_ARGV[0]);
      END IF;

      v_student_id := NULLIF(v_event_row ->> 'student_id', '');
      IF v_student_id IS NOT NULL THEN
        SELECT s.class_id
          INTO v_student_class_id
        FROM public.sa_students AS s
        WHERE s.id = v_student_id
        LIMIT 1;
        IF NULLIF(v_student_class_id, '') IS NOT NULL THEN
          v_scope_class_ids := array_append(v_scope_class_ids, v_student_class_id);
        END IF;
      END IF;
    END LOOP;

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
