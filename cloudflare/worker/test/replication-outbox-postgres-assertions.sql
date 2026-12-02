\set ON_ERROR_STOP on
BEGIN;

INSERT INTO public.sa_attendance(id,payload) VALUES ('att-1','present');
UPDATE public.sa_attendance SET payload=payload WHERE id='att-1';
UPDATE public.sa_attendance SET payload='absent' WHERE id='att-1';
DELETE FROM public.sa_attendance WHERE id='att-1';

INSERT INTO public.sa_users(id,payload,password,metadata) VALUES ('teacher-1','teacher row','plaintext-must-not-replicate','{"safe":"ok","nested":{"token":"do-not-copy"}}');
INSERT INTO public.sa_teacher_parent_link_permission(id,enabled) VALUES (true,true);

DO $assertions$
DECLARE
  v_count integer;
  v_ids uuid[];
  v_tokens uuid[];
  v_password_leaks integer;
  v_deleted integer;
  v_revision bigint;
  v_baseline uuid;
  v_baseline_rows integer;
  v_baseline_tables integer;
  v_baseline_password_leaks integer;
  v_finish boolean;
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

  -- One SQL function call captures all allowlisted tables under a single
  -- PostgreSQL statement snapshot, and never includes legacy passwords.
  v_baseline := public.sa_replication_create_baseline_snapshot();
  SELECT count(*) INTO v_baseline_tables
  FROM public.sa_replication_baseline_manifest(v_baseline);
  IF v_baseline_tables <> 21 THEN
    RAISE EXCEPTION 'expected 21 baseline tables, got %',v_baseline_tables;
  END IF;

  SELECT count(*) INTO v_baseline_rows
  FROM public.sa_replication_read_baseline_chunk(v_baseline,'sa_users',NULL,25);
  IF v_baseline_rows <> 1 THEN
    RAISE EXCEPTION 'expected one baseline user, got %',v_baseline_rows;
  END IF;

  SELECT count(*) INTO v_baseline_password_leaks
  FROM public.sa_replication_read_baseline_chunk(v_baseline,'sa_users',NULL,25) b
  WHERE b.payload ? 'password' OR b.payload -> 'metadata' -> 'nested' ? 'token';
  IF v_baseline_password_leaks <> 0 THEN
    RAISE EXCEPTION 'baseline snapshot leaked password or nested token';
  END IF;

  SELECT public.sa_replication_finish_baseline_snapshot(v_baseline,true) INTO v_finish;
  IF NOT v_finish THEN RAISE EXCEPTION 'baseline snapshot completion was not recorded'; END IF;
  SELECT count(*) INTO v_baseline_rows
  FROM school_private.replication_baseline_rows WHERE baseline_id=v_baseline;
  IF v_baseline_rows <> 0 THEN RAISE EXCEPTION 'baseline snapshot rows were not cleaned'; END IF;
END $assertions$;

ROLLBACK;
