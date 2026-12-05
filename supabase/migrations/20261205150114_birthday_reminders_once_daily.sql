-- Run the school birthday reminder generator once daily at 07:00 Asia/Tehran.
-- pg_cron uses GMT in this project; 03:30 UTC equals 07:00 Tehran.
-- Use pg_cron's supported API; direct UPDATE on cron.job is not granted to postgres.
DO $$
DECLARE
  v_jobs integer;
BEGIN
  SELECT count(*) INTO v_jobs
    FROM cron.job
   WHERE jobid = 1
     AND command = 'select public.sa_generate_daily_birthday_reminders();';
  IF v_jobs <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one birthday cron job (jobid=1), found %', v_jobs;
  END IF;
  PERFORM cron.alter_job(1, '30 3 * * *', NULL, NULL, NULL, NULL);
END
$$;
