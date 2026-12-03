#!/usr/bin/env bash
set -euo pipefail

row_id="snapshot-barrier-concurrency-fixture"
psql -v ON_ERROR_STOP=1 -c "
  BEGIN;
  INSERT INTO public.sa_attendance(id,payload) VALUES ('$row_id','committed-before-watermark');
  SELECT pg_sleep(3);
  COMMIT;
" >/tmp/school-replication-writer.log 2>&1 &
writer_pid=$!

# Give the writer time to acquire the shared transaction lock, then request
# the exclusive watermark barrier. It must wait for the writer to commit.
sleep 1
started_at=$(date +%s)
watermark=$(psql -v ON_ERROR_STOP=1 -At -c "SELECT public.sa_replication_capture_outbox_watermark()")
elapsed=$(( $(date +%s) - started_at ))
wait "$writer_pid"

event_seq=$(psql -v ON_ERROR_STOP=1 -At -c "
  SELECT event_seq FROM school_private.replication_outbox
  WHERE table_name='sa_attendance' AND row_id='$row_id' AND operation='insert'
")
test -n "$event_seq"
test "$watermark" -ge "$event_seq"
test "$elapsed" -ge 2

echo "snapshot barrier waited ${elapsed}s; committed event_seq=$event_seq; watermark=$watermark"
