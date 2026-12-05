-- Keep the incremental-sync token scope consistent with the class resolution used by myClasses().
-- Some legitimate teacher accounts have empty/stale sa_users.class_ids while sa_classes
-- assigns their classes by exact teacher_user or teacher_name. Without this fallback,
-- those teachers receive an empty delta scope and silently miss later class changes.
CREATE OR REPLACE FUNCTION public.issue_sa_student_photo_token(p_username text, p_password text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user public.sa_users%rowtype;
  v_token text;
  v_class_ids text[];
BEGIN
  IF COALESCE(length(p_username), 0) = 0 OR COALESCE(length(p_password), 0) = 0 THEN
    RAISE EXCEPTION 'ورود نامعتبر است';
  END IF;

  SELECT *
    INTO v_user
  FROM public.sa_users
  WHERE lower(trim(username)) = lower(trim(p_username))
     OR lower(trim(full_name)) = lower(trim(p_username))
  LIMIT 1;

  IF NOT FOUND
     OR COALESCE(v_user.password, '') <> p_password
     OR lower(COALESCE(v_user.role, '')) NOT IN ('admin', 'manager', 'teacher') THEN
    RAISE EXCEPTION 'ورود نامعتبر است';
  END IF;

  v_class_ids := COALESCE(v_user.class_ids, ARRAY[]::text[]);

  -- Match the frontend's myClasses() fallback exactly:
  -- use the explicit class_ids when at least one still exists; otherwise resolve
  -- assigned classes by exact username/full-name equality (case/space normalized).
  IF lower(v_user.role) = 'teacher'
     AND NOT EXISTS (
       SELECT 1
       FROM public.sa_classes AS c
       WHERE c.id = ANY(v_class_ids)
     ) THEN
    SELECT COALESCE(array_agg(DISTINCT c.id), ARRAY[]::text[])
      INTO v_class_ids
    FROM public.sa_classes AS c
    WHERE (
      NULLIF(trim(v_user.username), '') IS NOT NULL
      AND lower(trim(COALESCE(c.teacher_user, ''))) = lower(trim(v_user.username))
    ) OR (
      NULLIF(trim(v_user.full_name), '') IS NOT NULL
      AND lower(trim(COALESCE(c.teacher_name, ''))) = lower(trim(v_user.full_name))
    );
  END IF;

  v_token := replace(pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text, '-', '');

  INSERT INTO public.sa_student_photo_tokens
    (token, user_id, username, role, class_ids, expires_at)
  VALUES
    (v_token, v_user.id, v_user.username, lower(v_user.role), v_class_ids, now() + interval '12 hours');

  RETURN v_token;
END;
$function$;
