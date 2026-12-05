-- Restore the previous 07:00, 18:00 and 23:00 Asia/Tehran schedule.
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
  PERFORM cron.alter_job(1, '30 3,14,19 * * *', NULL, NULL, NULL, NULL);
END
$$;
