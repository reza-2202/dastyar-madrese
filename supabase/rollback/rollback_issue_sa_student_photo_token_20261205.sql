-- Rollback for 20261205113000_align_delta_token_teacher_scope.sql.
-- Restores the exact pre-change token class scope behavior.
CREATE OR REPLACE FUNCTION public.issue_sa_student_photo_token(p_username text, p_password text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user public.sa_users%rowtype;
  v_token text;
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

  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  INSERT INTO public.sa_student_photo_tokens
    (token, user_id, username, role, class_ids, expires_at)
  VALUES
    (v_token, v_user.id, v_user.username, lower(v_user.role),
     COALESCE(v_user.class_ids, '{}'::text[]), now() + interval '12 hours');

  RETURN v_token;
END;
$function$;
