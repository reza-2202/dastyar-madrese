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
  v_claimed_event_seqs bigint[];
  v_password_leaks integer;
  v_deleted integer;
  v_revision bigint;
  v_baseline uuid;
  v_baseline_rows integer;
  v_baseline_tables integer;
  v_baseline_password_leaks integer;
  v_baseline_revision bigint;
  v_finish boolean;
  v_failback_applied integer;
  v_failback_duplicates integer;
  v_failback_events jsonb;
  v_stored_password text;
  v_authority_epoch bigint;
  v_start_event_seq bigint;
  v_watermark bigint;
  v_event_seq_count integer;
  v_event_seq_unique integer;
  v_watermark_total bigint;
  v_watermark_delivered bigint;
  v_watermark_pending bigint;
  v_watermark_leases bigint;
  v_watermark_retry bigint;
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

  SELECT array_agg(event_id ORDER BY event_seq),
         array_agg(lock_token ORDER BY event_seq),
         array_agg(event_seq ORDER BY event_seq)
  INTO v_ids,v_tokens,v_claimed_event_seqs
  FROM public.sa_replication_claim_batch(20);
  IF cardinality(v_ids) <> 5 THEN RAISE EXCEPTION 'expected to claim 5 events'; END IF;
  IF v_claimed_event_seqs IS NULL OR cardinality(v_claimed_event_seqs) <> 5 OR
     v_claimed_event_seqs[1] >= v_claimed_event_seqs[2] OR
     v_claimed_event_seqs[2] >= v_claimed_event_seqs[3] THEN
    RAISE EXCEPTION 'claim API did not return events in source sequence order';
  END IF;

  SELECT total_events,delivered_events,pending_events,active_leases,retry_wait_events
  INTO v_watermark_total,v_watermark_delivered,v_watermark_pending,v_watermark_leases,v_watermark_retry
  FROM public.sa_replication_watermark_status(v_claimed_event_seqs[cardinality(v_claimed_event_seqs)]);
  IF v_watermark_total <> 5 OR v_watermark_delivered <> 0 OR
     v_watermark_pending <> 5 OR v_watermark_leases <> 5 OR v_watermark_retry <> 0 THEN
    RAISE EXCEPTION 'watermark status failed to expose outstanding leased events';
  END IF;

  SELECT public.sa_replication_ack_batch(v_ids,v_tokens,true,NULL) INTO v_count;
  IF v_count <> 5 THEN RAISE EXCEPTION 'expected to acknowledge 5 events, got %',v_count; END IF;

  SELECT count(*) INTO v_count
  FROM school_private.replication_outbox WHERE delivered_at IS NULL;
  IF v_count <> 0 THEN RAISE EXCEPTION 'outbox still has pending events'; END IF;

  SELECT pending_events INTO v_watermark_pending
  FROM public.sa_replication_watermark_status(v_claimed_event_seqs[cardinality(v_claimed_event_seqs)]);
  IF v_watermark_pending <> 0 THEN
    RAISE EXCEPTION 'watermark still reports undelivered source events after acknowledgement';
  END IF;
  
  SELECT count(*) INTO v_count
  FROM public.sa_replication_read_watermark_manifest(
    v_claimed_event_seqs[cardinality(v_claimed_event_seqs)],0,100
  );
  IF v_count <> 5 THEN
    RAISE EXCEPTION 'bounded watermark manifest did not return all 5 source events';
  END IF;
  SELECT count(DISTINCT event_seq) INTO v_event_seq_unique
  FROM public.sa_replication_read_watermark_manifest(
    v_claimed_event_seqs[cardinality(v_claimed_event_seqs)],0,100
  );
  IF v_event_seq_unique <> 5 THEN
    RAISE EXCEPTION 'watermark manifest contains duplicate event sequences';
  END IF;

  -- One SQL function call captures all allowlisted tables under a single
  -- PostgreSQL statement snapshot, and never includes legacy passwords.
  SELECT count(*),count(DISTINCT event_seq) INTO v_event_seq_count,v_event_seq_unique
  FROM school_private.replication_outbox;
  IF v_event_seq_count <> v_event_seq_unique OR EXISTS (
    SELECT 1 FROM school_private.replication_outbox WHERE event_seq IS NULL OR event_seq < 1
  ) THEN RAISE EXCEPTION 'outbox stream positions are missing or duplicated'; END IF;

  v_baseline := public.sa_replication_create_fenced_baseline_snapshot();
  SELECT start_event_seq INTO v_start_event_seq
  FROM school_private.replication_baselines WHERE baseline_id=v_baseline;
  IF v_start_event_seq IS NULL OR v_start_event_seq < 0 THEN
    RAISE EXCEPTION 'fenced baseline did not persist its start watermark';
  END IF;
  SELECT public.sa_replication_capture_outbox_watermark() INTO v_watermark;
  IF v_watermark < v_start_event_seq THEN
    RAISE EXCEPTION 'outbox high-water mark moved backwards';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
    WHERE c.relname='sa_attendance' AND t.tgname='school_replication_writer_barrier' AND NOT t.tgisinternal
  ) THEN RAISE EXCEPTION 'source writer barrier trigger is missing'; END IF;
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

  SELECT max(b.row_revision) INTO v_baseline_revision
  FROM public.sa_replication_read_baseline_chunk(v_baseline,'sa_users',NULL,25) b;
  IF v_baseline_revision <> 1 THEN
    RAISE EXCEPTION 'baseline did not preserve source row revision 1, got %',v_baseline_revision;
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

  -- Simulate a backup-active interval, then replay ordered D1-originated
  -- changes into a fenced primary. All actions remain inside this rollback test.
  UPDATE school_private.replication_control
  SET authority_mode='backup_active',authority_epoch=1 WHERE id=1;
  SELECT public.sa_replication_begin_failback(1) INTO v_finish;
  IF NOT v_finish THEN RAISE EXCEPTION 'could not enter failback fence'; END IF;

  BEGIN
    INSERT INTO public.sa_attendance(id,payload) VALUES ('must-be-fenced','unsafe');
    RAISE EXCEPTION 'primary write unexpectedly succeeded during failback';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;

  v_failback_events := jsonb_build_array(
    jsonb_build_object(
      'event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b1001',
      'authority_epoch',1,'schema_version',1,'table_name','sa_attendance',
      'row_id','att-failback','operation','insert','row_revision',1,
      'payload',jsonb_build_object('id','att-failback','payload','backup-v1')
    ),
    jsonb_build_object(
      'event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b1002',
      'authority_epoch',1,'schema_version',1,'table_name','sa_attendance',
      'row_id','att-failback','operation','update','row_revision',2,
      'payload',jsonb_build_object('id','att-failback','payload','backup-v2')
    ),
    jsonb_build_object(
      'event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b1003',
      'authority_epoch',1,'schema_version',1,'table_name','sa_users',
      'row_id','teacher-1','operation','update','row_revision',2,
      'payload',jsonb_build_object('id','teacher-1','payload','teacher updated',
        'metadata',jsonb_build_object('safe','ok','nested',jsonb_build_object()))
    ),
    jsonb_build_object(
      'event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b1004',
      'authority_epoch',1,'schema_version',1,'table_name','sa_attendance',
      'row_id','att-failback','operation','delete','row_revision',3,'payload',NULL
    )
  );

  SELECT applied,duplicates INTO v_failback_applied,v_failback_duplicates
  FROM public.sa_replication_apply_backup_batch(1,v_failback_events);
  IF v_failback_applied <> 4 OR v_failback_duplicates <> 0 THEN
    RAISE EXCEPTION 'unexpected failback apply counts: %, %',v_failback_applied,v_failback_duplicates;
  END IF;

  SELECT applied,duplicates INTO v_failback_applied,v_failback_duplicates
  FROM public.sa_replication_apply_backup_batch(1,jsonb_build_array(v_failback_events->0));
  IF v_failback_applied <> 0 OR v_failback_duplicates <> 1 THEN
    RAISE EXCEPTION 'exact failback replay was not idempotent';
  END IF;

  IF EXISTS (SELECT 1 FROM public.sa_attendance WHERE id='att-failback') THEN
    RAISE EXCEPTION 'failback delete was not applied';
  END IF;
  SELECT password INTO v_stored_password FROM public.sa_users WHERE id='teacher-1';
  IF v_stored_password <> 'plaintext-must-not-replicate' THEN
    RAISE EXCEPTION 'failback changed the primary legacy password';
  END IF;

  SELECT public.sa_replication_finish_failback(1,4) INTO v_finish;
  IF NOT v_finish THEN RAISE EXCEPTION 'failback authority handoff did not complete'; END IF;
  SELECT authority_epoch INTO v_authority_epoch
  FROM school_private.replication_control WHERE id=1 AND authority_mode='primary';
  IF v_authority_epoch <> 2 THEN RAISE EXCEPTION 'failback did not advance authority epoch'; END IF;
END $assertions$;

ROLLBACK;
