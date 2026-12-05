-- Restore the previous 07:00, 18:00 and 23:00 Asia/Tehran schedule.
UPDATE cron.job
   SET schedule = '30 3,14,19 * * *'
 WHERE jobid = 1
   AND command = 'select public.sa_generate_daily_birthday_reminders();';
