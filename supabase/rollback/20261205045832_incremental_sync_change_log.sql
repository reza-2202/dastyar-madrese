-- Manual rollback for 20261205045832_incremental_sync_change_log.sql.
-- This removes only the newly added sync metadata infrastructure; school records are untouched.
DO $$
DECLARE item record;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('sa_users'),('sa_classes'),('sa_students'),('sa_attendance'),('sa_scores'),
    ('sa_competencies'),('sa_activities'),('sa_evaluations'),('sa_documents'),
    ('sa_messages'),('sa_discipline'),('sa_finance'),('sa_parent_portal_packages'),
    ('sa_weekly_schedules'),('sa_achievements'),('sa_student_guidance'),
    ('sa_homework_tasks'),('sa_homework_feedback'),('sa_class_homework'),
    ('sa_class_homework_feedback'),('sa_teacher_parent_link_permission'),
    ('sa_shared_inbox_files')
  ) AS tracked(table_name)
  LOOP
    IF to_regclass(format('public.%I', item.table_name)) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS dastyar_sync_capture ON public.%I', item.table_name);
    END IF;
  END LOOP;
END;
$$;
DROP FUNCTION IF EXISTS public.get_sa_sync_changes(bigint, integer);
DROP FUNCTION IF EXISTS public.capture_sa_sync_change();
DROP TABLE IF EXISTS public.sa_sync_changes;
