-- Platform setup for a fresh Supabase project.
-- Apply only after database/schema-baseline.sql succeeds.
-- This file contains configuration only; it does not copy school records.

create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists pg_stat_statements with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

-- Restore the small realtime signal surface used by the app.
do $$
declare r record;
begin
  for r in
    select * from (values
      ('public','teacher_entries'),
      ('public','sa_classes'),
      ('public','sa_students'),
      ('public','sa_attendance'),
      ('public','sa_scores'),
      ('public','sa_competencies'),
      ('public','sa_activities'),
      ('public','sa_evaluations'),
      ('public','sa_documents'),
      ('public','sa_messages'),
      ('public','sa_discipline'),
      ('public','sa_finance'),
      ('public','sa_achievements'),
      ('public','sa_student_guidance'),
      ('public','sa_homework_tasks'),
      ('public','sa_homework_feedback'),
      ('public','sa_class_homework'),
      ('public','sa_class_homework_feedback'),
      ('public','sa_sync_pulse')
    ) as t(schema_name,table_name)
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname='supabase_realtime'
        and schemaname=r.schema_name
        and tablename=r.table_name
    ) then
      execute format('alter publication supabase_realtime add table %I.%I',r.schema_name,r.table_name);
    end if;
  end loop;
end $$;

-- Daily birthday reminder generation, once per day at 07:00 Tehran time
-- (03:30 UTC). Safe to re-run: replaces a previous job with the same name.
do $$
declare v_job_id bigint;
begin
  for v_job_id in select jobid from cron.job where jobname='dastyar-student-birthday-reminders'
  loop
    perform cron.unschedule(v_job_id);
  end loop;
  perform cron.schedule(
    'dastyar-student-birthday-reminders',
    '30 3 * * *',
    'select public.sa_generate_daily_birthday_reminders();'
  );
end $$;
