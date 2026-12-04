\set ON_ERROR_STOP on
BEGIN;

INSERT INTO public.sa_attendance(id,payload) VALUES ('att-1','present');
UPDATE public.sa_attendance SET payload=payload WHERE id='att-1';
UPDATE public.sa_attendance SET payload='absent' WHERE id='att-1';
DELETE FROM public.sa_attendance WHERE id='att-1';

INSERT INTO public.sa_users(id,payload,password,metadata) VALUES ('teacher-1','teacher row','plaintext-must-not-replicate','{"safe":"ok","nested":{"token":"do-not-copy"}}');
INSERT INTO public.sa_documents(id,payload) VALUES ('excluded-doc','must-not-enter-outbox');
INSERT INTO public.sa_shared_inbox_files(id,payload) VALUES ('excluded-file','must-not-enter-outbox');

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
  v_manifest_total bigint;
  v_projected_rows integer;
  v_baseline_revision bigint;
  v_finish boolean;
  v_failback_applied integer;
  v_failback_duplicates integer;
  v_failback_events jsonb;
  v_stored_password text;
  v_auth_revision bigint;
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
  IF school_private.replication_structured_payload('sa_students',
      '{"id":"student-1","first_name":"Test","birth_date":"1390/01/01","photo_path":"private/photo.jpg"}'::jsonb) ? 'photo_path' THEN
    RAISE EXCEPTION 'student photo path leaked into structured projection';
  END IF;
  IF school_private.replication_structured_payload('sa_achievements',
      '{"id":"award-1","title":"commendation","medal_image_url":"private/medal.png","certificate_path":"private/cert.pdf"}'::jsonb)
      ?| ARRAY['medal_image_url','certificate_path'] THEN
    RAISE EXCEPTION 'certificate media reference leaked into structured projection';
  END IF;
  IF school_private.replication_structured_payload('sa_messages',
      '{"id":"message-1","body":"notice","audio_url":"private/audio.mp3"}'::jsonb) ? 'audio_url' THEN
    RAISE EXCEPTION 'message audio reference leaked into structured projection';
  END IF;
  IF school_private.replication_structured_payload('sa_class_homework',
      '{"id":"task-1","items":[{"title":"math","file_path":"private/file.pdf","text":"solve"}]}'::jsonb)
      -> 'items' -> 0 ? 'file_path' THEN
    RAISE EXCEPTION 'nested homework file reference leaked into structured projection';
  END IF;
  IF school_private.replication_structured_payload('teacher_entries',
      '{"id":9007199254740993,"details":"teacher entry"}'::jsonb) ->> 'id' <> '9007199254740993' THEN
    RAISE EXCEPTION 'bigint teacher entry identity lost precision';
  END IF;

  SELECT count(*) INTO v_count FROM school_private.replication_outbox;
  IF v_count <> 4 THEN RAISE EXCEPTION 'expected 4 in-scope outbox events, got %',v_count; END IF;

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
  WHERE table_name IN ('sa_documents','sa_shared_inbox_files','sa_teacher_parent_link_permission','sa_finance');
  IF v_count <> 0 THEN RAISE EXCEPTION 'excluded table data entered the replication outbox'; END IF;

  SELECT array_agg(event_id ORDER BY event_seq),
         array_agg(lock_token ORDER BY event_seq),
         array_agg(event_seq ORDER BY event_seq)
  INTO v_ids,v_tokens,v_claimed_event_seqs
  FROM public.sa_replication_claim_batch(20);
  IF cardinality(v_ids) <> 4 THEN RAISE EXCEPTION 'expected to claim 4 events'; END IF;
  IF v_claimed_event_seqs IS NULL OR cardinality(v_claimed_event_seqs) <> 4 OR
     v_claimed_event_seqs[1] >= v_claimed_event_seqs[2] OR
     v_claimed_event_seqs[2] >= v_claimed_event_seqs[3] THEN
    RAISE EXCEPTION 'claim API did not return events in source sequence order';
  END IF;

  SELECT total_events,delivered_events,pending_events,active_leases,retry_wait_events
  INTO v_watermark_total,v_watermark_delivered,v_watermark_pending,v_watermark_leases,v_watermark_retry
  FROM public.sa_replication_watermark_status(v_claimed_event_seqs[cardinality(v_claimed_event_seqs)]);
  IF v_watermark_total <> 4 OR v_watermark_delivered <> 0 OR
     v_watermark_pending <> 4 OR v_watermark_leases <> 4 OR v_watermark_retry <> 0 THEN
    RAISE EXCEPTION 'watermark status failed to expose outstanding leased events';
  END IF;

  SELECT public.sa_replication_ack_batch(v_ids,v_tokens,true,NULL) INTO v_count;
  IF v_count <> 4 THEN RAISE EXCEPTION 'expected to acknowledge 4 events, got %',v_count; END IF;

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
  IF v_count <> 4 THEN
    RAISE EXCEPTION 'bounded watermark manifest did not return all 4 in-scope source events';
  END IF;
  SELECT count(DISTINCT event_seq) INTO v_event_seq_unique
  FROM public.sa_replication_read_watermark_manifest(
    v_claimed_event_seqs[cardinality(v_claimed_event_seqs)],0,100
  );
  IF v_event_seq_unique <> 4 THEN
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
  IF public.sa_replication_baseline_start_watermark(v_baseline) <> v_start_event_seq THEN
    RAISE EXCEPTION 'service-role baseline start watermark RPC returned a different boundary';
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
  IF v_baseline_tables <> 19 THEN
    RAISE EXCEPTION 'expected 19 structured baseline tables, got %',v_baseline_tables;
  END IF;
  SELECT sum(expected_rows) INTO v_manifest_total
  FROM public.sa_replication_baseline_manifest(v_baseline);
  IF v_manifest_total <> 20 THEN
    RAISE EXCEPTION 'expected 20 synthetic structured rows across 19 tables, got %',v_manifest_total;
  END IF;
  IF (SELECT expected_rows FROM public.sa_replication_baseline_manifest(v_baseline) WHERE table_name='sa_students') <> 1 OR
     (SELECT expected_rows FROM public.sa_replication_baseline_manifest(v_baseline) WHERE table_name='sa_attendance') <> 1 OR
     (SELECT expected_rows FROM public.sa_replication_baseline_manifest(v_baseline) WHERE table_name='sa_discipline') <> 1 OR
     (SELECT expected_rows FROM public.sa_replication_baseline_manifest(v_baseline) WHERE table_name='sa_evaluations') <> 1 OR
     (SELECT expected_rows FROM public.sa_replication_baseline_manifest(v_baseline) WHERE table_name='sa_scores') <> 1 OR
     (SELECT expected_rows FROM public.sa_replication_baseline_manifest(v_baseline) WHERE table_name='sa_class_homework') <> 1 OR
     (SELECT expected_rows FROM public.sa_replication_baseline_manifest(v_baseline) WHERE table_name='sa_weekly_schedules') <> 1 OR
     (SELECT expected_rows FROM public.sa_replication_baseline_manifest(v_baseline) WHERE table_name='sa_messages') <> 1 OR
     (SELECT expected_rows FROM public.sa_replication_baseline_manifest(v_baseline) WHERE table_name='sa_achievements') <> 1 OR
     (SELECT expected_rows FROM public.sa_replication_baseline_manifest(v_baseline) WHERE table_name='sa_users') <> 2 OR
     (SELECT expected_rows FROM public.sa_replication_baseline_manifest(v_baseline) WHERE table_name='profiles') <> 1 OR
     (SELECT expected_rows FROM public.sa_replication_baseline_manifest(v_baseline) WHERE table_name='teacher_entries') <> 1 THEN
    RAISE EXCEPTION 'one or more structured domain tables are missing their expected baseline row';
  END IF;

  SELECT count(*) INTO v_baseline_rows
  FROM public.sa_replication_read_baseline_chunk(v_baseline,'sa_users',NULL,25);
  IF v_baseline_rows <> 2 THEN
    RAISE EXCEPTION 'expected two baseline user directory rows, got %',v_baseline_rows;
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
  SELECT count(*) INTO v_projected_rows
  FROM public.sa_replication_read_baseline_chunk(v_baseline,'sa_students',NULL,25) b
  WHERE b.row_id='student-stage3' AND b.payload->>'first_name'='دانش‌آموز'
    AND NOT (b.payload ? 'photo_path');
  IF v_projected_rows <> 1 THEN RAISE EXCEPTION 'student structured row or photo exclusion failed'; END IF;
  SELECT count(*) INTO v_projected_rows
  FROM public.sa_replication_read_baseline_chunk(v_baseline,'sa_attendance',NULL,25) b
  WHERE b.row_id='attendance-stage3' AND b.payload->>'status'='absent';
  IF v_projected_rows <> 1 THEN RAISE EXCEPTION 'attendance baseline row missing'; END IF;
  SELECT count(*) INTO v_projected_rows
  FROM public.sa_replication_read_baseline_chunk(v_baseline,'sa_discipline',NULL,25) b
  WHERE b.row_id='discipline-stage3' AND b.payload->>'details'='تذکر آزمایشی';
  IF v_projected_rows <> 1 THEN RAISE EXCEPTION 'discipline baseline row missing'; END IF;
  SELECT count(*) INTO v_projected_rows
  FROM public.sa_replication_read_baseline_chunk(v_baseline,'sa_evaluations',NULL,25) b
  WHERE b.row_id='evaluation-stage3' AND b.payload->>'score'='18';
  IF v_projected_rows <> 1 THEN RAISE EXCEPTION 'evaluation baseline row missing'; END IF;
  SELECT count(*) INTO v_projected_rows
  FROM public.sa_replication_read_baseline_chunk(v_baseline,'sa_class_homework',NULL,25) b
  WHERE b.row_id='homework-stage3' AND b.payload->'items'->0 ? 'text'
    AND NOT (b.payload->'items'->0 ? 'file_path');
  IF v_projected_rows <> 1 THEN RAISE EXCEPTION 'homework text or nested file exclusion failed'; END IF;
  SELECT count(*) INTO v_projected_rows
  FROM public.sa_replication_read_baseline_chunk(v_baseline,'sa_weekly_schedules',NULL,25) b
  WHERE b.row_id='schedule-stage3' AND b.payload->'slots'->0 ? 'subject'
    AND NOT (b.payload->'slots'->0 ? 'file_url');
  IF v_projected_rows <> 1 THEN RAISE EXCEPTION 'weekly schedule text or nested URL exclusion failed'; END IF;
  SELECT count(*) INTO v_projected_rows
  FROM public.sa_replication_read_baseline_chunk(v_baseline,'sa_messages',NULL,25) b
  WHERE b.row_id='message-stage3' AND b.payload->>'body'='متن پیام'
    AND NOT (b.payload ? 'audio_url');
  IF v_projected_rows <> 1 THEN RAISE EXCEPTION 'message text or audio exclusion failed'; END IF;
  SELECT count(*) INTO v_projected_rows
  FROM public.sa_replication_read_baseline_chunk(v_baseline,'sa_achievements',NULL,25) b
  WHERE b.row_id='achievement-stage3' AND b.payload->>'title'='تشویق آزمایشی'
    AND NOT (b.payload ? 'medal_image_url');
  IF v_projected_rows <> 1 THEN RAISE EXCEPTION 'achievement text or image exclusion failed'; END IF;
  SELECT count(*) INTO v_projected_rows
  FROM public.sa_replication_read_baseline_chunk(v_baseline,'teacher_entries',NULL,25) b
  WHERE b.row_id=(SELECT id::text FROM public.teacher_entries LIMIT 1)
    AND b.payload->>'id'=b.row_id;
  IF v_projected_rows <> 1 THEN RAISE EXCEPTION 'teacher entry bigint id precision failed in baseline'; END IF;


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

  v_failback_events := v_failback_events || jsonb_build_array(
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2001','authority_epoch',1,'schema_version',1,'table_name','sa_classes','row_id','fb-sa_classes','operation','insert','row_revision',1,'payload',jsonb_build_object('id','fb-sa_classes','payload','v1')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2002','authority_epoch',1,'schema_version',1,'table_name','sa_classes','row_id','fb-sa_classes','operation','update','row_revision',2,'payload',jsonb_build_object('id','fb-sa_classes','payload','v2')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2003','authority_epoch',1,'schema_version',1,'table_name','sa_classes','row_id','fb-sa_classes','operation','delete','row_revision',3,'payload',NULL),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2004','authority_epoch',1,'schema_version',1,'table_name','sa_students','row_id','fb-sa_students','operation','insert','row_revision',1,'payload',jsonb_build_object('id','fb-sa_students','payload','v1')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2005','authority_epoch',1,'schema_version',1,'table_name','sa_students','row_id','fb-sa_students','operation','update','row_revision',2,'payload',jsonb_build_object('id','fb-sa_students','payload','v2')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2006','authority_epoch',1,'schema_version',1,'table_name','sa_finance','row_id','fb-sa_finance','operation','insert','row_revision',1,'payload',jsonb_build_object('id','fb-sa_finance','payload','v1')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2007','authority_epoch',1,'schema_version',1,'table_name','sa_finance','row_id','fb-sa_finance','operation','update','row_revision',2,'payload',jsonb_build_object('id','fb-sa_finance','payload','v2')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2008','authority_epoch',1,'schema_version',1,'table_name','sa_finance','row_id','fb-sa_finance','operation','delete','row_revision',3,'payload',NULL),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2009','authority_epoch',1,'schema_version',1,'table_name','sa_activities','row_id','fb-sa_activities','operation','insert','row_revision',1,'payload',jsonb_build_object('id','fb-sa_activities','payload','v1')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2010','authority_epoch',1,'schema_version',1,'table_name','sa_activities','row_id','fb-sa_activities','operation','update','row_revision',2,'payload',jsonb_build_object('id','fb-sa_activities','payload','v2')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2011','authority_epoch',1,'schema_version',1,'table_name','sa_activities','row_id','fb-sa_activities','operation','delete','row_revision',3,'payload',NULL),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2012','authority_epoch',1,'schema_version',1,'table_name','sa_class_homework','row_id','fb-sa_class_homework','operation','insert','row_revision',1,'payload',jsonb_build_object('id','fb-sa_class_homework','payload','v1')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2013','authority_epoch',1,'schema_version',1,'table_name','sa_class_homework','row_id','fb-sa_class_homework','operation','update','row_revision',2,'payload',jsonb_build_object('id','fb-sa_class_homework','payload','v2')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2014','authority_epoch',1,'schema_version',1,'table_name','sa_class_homework','row_id','fb-sa_class_homework','operation','delete','row_revision',3,'payload',NULL),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2015','authority_epoch',1,'schema_version',1,'table_name','sa_class_homework_feedback','row_id','fb-sa_class_homework_feedback','operation','insert','row_revision',1,'payload',jsonb_build_object('id','fb-sa_class_homework_feedback','payload','v1')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2016','authority_epoch',1,'schema_version',1,'table_name','sa_class_homework_feedback','row_id','fb-sa_class_homework_feedback','operation','update','row_revision',2,'payload',jsonb_build_object('id','fb-sa_class_homework_feedback','payload','v2')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2017','authority_epoch',1,'schema_version',1,'table_name','sa_class_homework_feedback','row_id','fb-sa_class_homework_feedback','operation','delete','row_revision',3,'payload',NULL),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2018','authority_epoch',1,'schema_version',1,'table_name','sa_competencies','row_id','fb-sa_competencies','operation','insert','row_revision',1,'payload',jsonb_build_object('id','fb-sa_competencies','payload','v1')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2019','authority_epoch',1,'schema_version',1,'table_name','sa_competencies','row_id','fb-sa_competencies','operation','update','row_revision',2,'payload',jsonb_build_object('id','fb-sa_competencies','payload','v2')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2020','authority_epoch',1,'schema_version',1,'table_name','sa_competencies','row_id','fb-sa_competencies','operation','delete','row_revision',3,'payload',NULL),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2021','authority_epoch',1,'schema_version',1,'table_name','sa_discipline','row_id','fb-sa_discipline','operation','insert','row_revision',1,'payload',jsonb_build_object('id','fb-sa_discipline','payload','v1')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2022','authority_epoch',1,'schema_version',1,'table_name','sa_discipline','row_id','fb-sa_discipline','operation','update','row_revision',2,'payload',jsonb_build_object('id','fb-sa_discipline','payload','v2')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2023','authority_epoch',1,'schema_version',1,'table_name','sa_discipline','row_id','fb-sa_discipline','operation','delete','row_revision',3,'payload',NULL),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2024','authority_epoch',1,'schema_version',1,'table_name','sa_evaluations','row_id','fb-sa_evaluations','operation','insert','row_revision',1,'payload',jsonb_build_object('id','fb-sa_evaluations','payload','v1')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2025','authority_epoch',1,'schema_version',1,'table_name','sa_evaluations','row_id','fb-sa_evaluations','operation','update','row_revision',2,'payload',jsonb_build_object('id','fb-sa_evaluations','payload','v2')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2026','authority_epoch',1,'schema_version',1,'table_name','sa_evaluations','row_id','fb-sa_evaluations','operation','delete','row_revision',3,'payload',NULL),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2027','authority_epoch',1,'schema_version',1,'table_name','sa_homework_feedback','row_id','fb-sa_homework_feedback','operation','insert','row_revision',1,'payload',jsonb_build_object('id','fb-sa_homework_feedback','payload','v1')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2028','authority_epoch',1,'schema_version',1,'table_name','sa_homework_feedback','row_id','fb-sa_homework_feedback','operation','update','row_revision',2,'payload',jsonb_build_object('id','fb-sa_homework_feedback','payload','v2')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2029','authority_epoch',1,'schema_version',1,'table_name','sa_homework_feedback','row_id','fb-sa_homework_feedback','operation','delete','row_revision',3,'payload',NULL),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2030','authority_epoch',1,'schema_version',1,'table_name','sa_homework_tasks','row_id','fb-sa_homework_tasks','operation','insert','row_revision',1,'payload',jsonb_build_object('id','fb-sa_homework_tasks','payload','v1')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2031','authority_epoch',1,'schema_version',1,'table_name','sa_homework_tasks','row_id','fb-sa_homework_tasks','operation','update','row_revision',2,'payload',jsonb_build_object('id','fb-sa_homework_tasks','payload','v2')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2032','authority_epoch',1,'schema_version',1,'table_name','sa_scores','row_id','fb-sa_scores','operation','insert','row_revision',1,'payload',jsonb_build_object('id','fb-sa_scores','payload','v1')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2033','authority_epoch',1,'schema_version',1,'table_name','sa_scores','row_id','fb-sa_scores','operation','update','row_revision',2,'payload',jsonb_build_object('id','fb-sa_scores','payload','v2')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2034','authority_epoch',1,'schema_version',1,'table_name','sa_scores','row_id','fb-sa_scores','operation','delete','row_revision',3,'payload',NULL),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2035','authority_epoch',1,'schema_version',1,'table_name','sa_weekly_schedules','row_id','fb-sa_weekly_schedules','operation','insert','row_revision',1,'payload',jsonb_build_object('id','fb-sa_weekly_schedules','payload','v1')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2036','authority_epoch',1,'schema_version',1,'table_name','sa_weekly_schedules','row_id','fb-sa_weekly_schedules','operation','update','row_revision',2,'payload',jsonb_build_object('id','fb-sa_weekly_schedules','payload','v2')),
    jsonb_build_object('event_id','8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2037','authority_epoch',1,'schema_version',1,'table_name','sa_weekly_schedules','row_id','fb-sa_weekly_schedules','operation','delete','row_revision',3,'payload',NULL)
  );

  SELECT applied,duplicates INTO v_failback_applied,v_failback_duplicates
  FROM public.sa_replication_apply_backup_batch(1,v_failback_events);
  IF v_failback_applied <> 41 OR v_failback_duplicates <> 0 THEN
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
  SELECT auth_revision INTO v_auth_revision FROM public.sa_users WHERE id='teacher-1';
  IF v_auth_revision <> 1 THEN
    RAISE EXCEPTION 'failback changed or nulled the primary auth revision';
  END IF;
  SELECT payload INTO v_stored_password FROM public.sa_students WHERE id='fb-sa_students';
  IF v_stored_password <> 'v2' THEN RAISE EXCEPTION 'student update did not replay'; END IF;
  SELECT payload INTO v_stored_password FROM public.sa_homework_tasks WHERE id='fb-sa_homework_tasks';
  IF v_stored_password <> 'v2' THEN RAISE EXCEPTION 'homework task update did not replay'; END IF;
  IF EXISTS (SELECT 1 FROM public.sa_classes WHERE id='fb-sa_classes') OR
     EXISTS (SELECT 1 FROM public.sa_finance WHERE id='fb-sa_finance') OR
     EXISTS (SELECT 1 FROM public.sa_activities WHERE id='fb-sa_activities') OR
     EXISTS (SELECT 1 FROM public.sa_class_homework WHERE id='fb-sa_class_homework') OR
     EXISTS (SELECT 1 FROM public.sa_class_homework_feedback WHERE id='fb-sa_class_homework_feedback') OR
     EXISTS (SELECT 1 FROM public.sa_competencies WHERE id='fb-sa_competencies') OR
     EXISTS (SELECT 1 FROM public.sa_discipline WHERE id='fb-sa_discipline') OR
     EXISTS (SELECT 1 FROM public.sa_evaluations WHERE id='fb-sa_evaluations') OR
     EXISTS (SELECT 1 FROM public.sa_homework_feedback WHERE id='fb-sa_homework_feedback') OR
     EXISTS (SELECT 1 FROM public.sa_scores WHERE id='fb-sa_scores') OR
     EXISTS (SELECT 1 FROM public.sa_weekly_schedules WHERE id='fb-sa_weekly_schedules') THEN
    RAISE EXCEPTION 'one or more supported CRUD delete events were not replayed';
  END IF;

  SELECT public.sa_replication_finish_failback(1,41) INTO v_finish;
  IF NOT v_finish THEN RAISE EXCEPTION 'failback authority handoff did not complete'; END IF;
  SELECT authority_epoch INTO v_authority_epoch
  FROM school_private.replication_control WHERE id=1 AND authority_mode='primary';
  IF v_authority_epoch <> 2 THEN RAISE EXCEPTION 'failback did not advance authority epoch'; END IF;
END $assertions$;

ROLLBACK;
