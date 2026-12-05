-- Run the school birthday reminder generator once daily at 07:00 Asia/Tehran.
-- pg_cron uses GMT in this project; 03:30 UTC equals 07:00 Tehran.
DO $$
DECLARE
  v_rows integer;
BEGIN
  UPDATE cron.job
     SET schedule = '30 3 * * *'
   WHERE jobid = 1
     AND command = 'select public.sa_generate_daily_birthday_reminders();';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one birthday cron job (jobid=1), updated % rows', v_rows;
  END IF;
END
$$;
