ALTER TABLE public.sa_sync_changes
  ADD COLUMN IF NOT EXISTS scope_class_ids text[] NOT NULL DEFAULT '{}'::text[];

CREATE OR REPLACE FUNCTION public.capture_sa_sync_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_row jsonb;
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
    IF TG_OP = 'UPDATE' AND to_jsonb(OLD) IS NOT DISTINCT FROM v_row THEN
      RETURN NEW;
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

DROP POLICY IF EXISTS sa_sync_changes_read_metadata ON public.sa_sync_changes;
REVOKE ALL ON TABLE public.sa_sync_changes FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_sa_sync_changes(bigint, integer) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_sa_sync_changes(
  p_token text,
  p_after bigint DEFAULT 0,
  p_limit integer DEFAULT 500
)
RETURNS TABLE(seq bigint, table_name text, record_id text, operation text)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_role text;
  v_user_id text;
  v_class_ids text[];
BEGIN
  IF NULLIF(p_token, '') IS NULL THEN
    RAISE EXCEPTION 'SYNC_AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;

  SELECT lower(t.role), t.user_id, COALESCE(t.class_ids, ARRAY[]::text[])
    INTO v_role, v_user_id, v_class_ids
  FROM public.sa_student_photo_tokens AS t
  WHERE t.token = p_token
    AND t.expires_at > now()
  ORDER BY t.created_at DESC
  LIMIT 1;

  IF v_role IS NULL OR v_role NOT IN ('admin', 'manager', 'teacher') THEN
    RAISE EXCEPTION 'SYNC_AUTH_INVALID_OR_EXPIRED' USING ERRCODE = '28000';
  END IF;

  RETURN QUERY
  SELECT c.seq, c.table_name, c.record_id, c.operation
  FROM public.sa_sync_changes AS c
  WHERE c.seq > COALESCE(p_after, 0)
    AND (
      v_role IN ('admin', 'manager')
      OR (v_role = 'teacher' AND c.scope_class_ids && v_class_ids)
      OR (v_role = 'teacher' AND c.table_name = 'sa_users' AND c.record_id = v_user_id)
    )
  ORDER BY c.seq
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 500), 1), 500);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_sa_sync_changes(text, bigint, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_sa_sync_changes(text, bigint, integer) TO anon, authenticated;
