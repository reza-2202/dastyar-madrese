\set ON_ERROR_STOP on
BEGIN;

INSERT INTO public.sa_attendance(id,payload) VALUES ('att-1','present');
UPDATE public.sa_attendance SET payload=payload WHERE id='att-1';
UPDATE public.sa_attendance SET payload='absent' WHERE id='att-1';
DELETE FROM public.sa_attendance WHERE id='att-1';

INSERT INTO public.sa_users(id,payload,password,metadata) VALUES ('teacher-1','teacher row','plaintext-must-not-replicate','{"safe":"ok","nested":{"token":"do-not-copy"}}');
INSERT INTO public.sa_teacher_parent_link_permission(id,enabled) VALUES (true,true);

DO $$
DECLARE
  v_count integer;
  v_ids uuid[];
  v_tokens uuid[];
  v_password_leaks integer;
  v_deleted integer;
  v_revision bigint;
BEGIN
  SELECT count(*) INTO v_count FROM school_private.replication_outbox;
  IF v_count <> 5 THEN RAISE EXCEPTION 'expected 5 outbox events, got %',v_count; END IF;

  SELECT count(*) INTO v_password_leaks
  FROM school_private.replication_outbox
  WHERE table_name='sa_users' AND payload ? 'password';
  IF v_password_leaks <> 0 THEN RAISE EXCEPTION 'teacher password leaked into replication outbox'; END IF;

  SELECT count(*) INTO v_password_leaks
  FROM school_private.replication_outbox
  WHERE table_name='sa_users' AND payload -> 'metadata' ? 'nested'
    AND payload -> 'metadata' -> 'nested' ? 'token';
  IF v_password_leaks <> 0 THEN RAISE EXCEPTION 'nested token leaked into replication outbox'; END IF;

  SELECT row_revision INTO v_revision
  FROM school_private.replication_outbox
  WHERE table_name='sa_attendance' AND row_id='att-1' AND operation='delete';
  IF v_revision <> 3 THEN RAISE EXCEPTION 'expected delete revision 3, got %',v_revision; END IF;

  SELECT count(*) INTO v_deleted
  FROM school_private.replication_outbox
  WHERE table_name='sa_attendance' AND row_id='att-1' AND operation='delete' AND payload IS NULL;
  IF v_deleted <> 1 THEN RAISE EXCEPTION 'delete tombstone event missing'; END IF;

  SELECT count(*) INTO v_count
  FROM school_private.replication_outbox
  WHERE table_name='sa_teacher_parent_link_permission' AND row_id='true';
  IF v_count <> 1 THEN RAISE EXCEPTION 'boolean primary key was not captured correctly'; END IF;

  SELECT array_agg(event_id),array_agg(lock_token)
  INTO v_ids,v_tokens
  FROM public.sa_replication_claim_batch(20);
  IF cardinality(v_ids) <> 5 THEN RAISE EXCEPTION 'expected to claim 5 events'; END IF;

  SELECT public.sa_replication_ack_batch(v_ids,v_tokens,true,NULL) INTO v_count;
  IF v_count <> 5 THEN RAISE EXCEPTION 'expected to acknowledge 5 events, got %',v_count; END IF;

  SELECT count(*) INTO v_count
  FROM school_private.replication_outbox WHERE delivered_at IS NULL;
  IF v_count <> 0 THEN RAISE EXCEPTION 'outbox still has pending events'; END IF;
END $$;

ROLLBACK;
