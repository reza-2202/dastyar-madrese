\\set ON_ERROR_STOP on
BEGIN;

INSERT INTO public.sa_users(id,username,full_name,password,role,class_ids,payload,metadata)
VALUES ('auth-revision-test','teacher.revision','معلم آزمایشی','synthetic-password-never-replicate',
        'teacher',ARRAY['class-1'],'fixture','{"source":"test"}');

DO $assertions$
DECLARE
  v_revision bigint;
  v_leaks integer;
  v_events integer;
BEGIN
  SELECT auth_revision INTO v_revision
  FROM public.sa_users WHERE id='auth-revision-test';
  IF v_revision <> 1 THEN
    RAISE EXCEPTION 'new source account must start at auth_revision 1, got %',v_revision;
  END IF;

  UPDATE public.sa_users SET metadata='{"source":"metadata-only-change"}'
  WHERE id='auth-revision-test';
  SELECT auth_revision INTO v_revision
  FROM public.sa_users WHERE id='auth-revision-test';
  IF v_revision <> 1 THEN
    RAISE EXCEPTION 'non-auth metadata must not bump auth_revision, got %',v_revision;
  END IF;

  UPDATE public.sa_users SET password='synthetic-password-rotated'
  WHERE id='auth-revision-test';
  SELECT auth_revision INTO v_revision
  FROM public.sa_users WHERE id='auth-revision-test';
  IF v_revision <> 2 THEN
    RAISE EXCEPTION 'password change must increment auth_revision to 2, got %',v_revision;
  END IF;

  UPDATE public.sa_users SET role='manager'
  WHERE id='auth-revision-test';
  SELECT auth_revision INTO v_revision
  FROM public.sa_users WHERE id='auth-revision-test';
  IF v_revision <> 3 THEN
    RAISE EXCEPTION 'role change must increment auth_revision to 3, got %',v_revision;
  END IF;

  SELECT count(*) INTO v_leaks
  FROM school_private.replication_outbox
  WHERE table_name='sa_users' AND row_id='auth-revision-test'
    AND payload ? 'password';
  IF v_leaks <> 0 THEN
    RAISE EXCEPTION 'auth revision flow leaked password into the replication outbox';
  END IF;

  SELECT count(*) INTO v_events
  FROM school_private.replication_outbox
  WHERE table_name='sa_users' AND row_id='auth-revision-test';
  IF v_events <> 4 THEN
    RAISE EXCEPTION 'expected insert plus three updates in outbox, got %',v_events;
  END IF;
END
$assertions$;

ROLLBACK;
