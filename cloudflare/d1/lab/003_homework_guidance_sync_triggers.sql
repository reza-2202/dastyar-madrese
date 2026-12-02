-- LAB ONLY: apply only to dastyar-school-schema-lab-20261201.
-- Never apply this file to production D1/Supabase without separate review and approval.
-- Mirrors public.sa_sync_homework_task_from_guidance() behavior for INSERT/UPDATE.
-- D1 timestamps are expected to be ISO-8601 UTC strings; due_date uses Asia/Tehran (+03:30).

CREATE TRIGGER IF NOT EXISTS sa_student_guidance_homework_sync_insert
AFTER INSERT ON sa_student_guidance
WHEN length(trim(coalesce(NEW.homework,''))) > 0
BEGIN
  INSERT INTO sa_homework_tasks (
    guidance_id, student_id, class_id, source_type, source_id,
    subject, homework, guidance, duration, assigned_by, assigned_role,
    assigned_at, due_date, active, updated_at
  )
  VALUES (
    NEW.id, NEW.student_id, NEW.class_id, NEW.source_type, NEW.source_id,
    NEW.subject, trim(NEW.homework), coalesce(NEW.guidance,''),
    coalesce(NEW.duration,''), coalesce(NEW.created_by,''),
    coalesce(NEW.created_role,''), coalesce(NEW.created_at,CURRENT_TIMESTAMP),
    date(datetime(coalesce(NEW.created_at,CURRENT_TIMESTAMP),'+3 hours','+30 minutes'),'+1 day'),
    1, CURRENT_TIMESTAMP
  )
  ON CONFLICT(guidance_id) DO UPDATE SET
    student_id=excluded.student_id,
    class_id=excluded.class_id,
    source_type=excluded.source_type,
    source_id=excluded.source_id,
    subject=excluded.subject,
    homework=excluded.homework,
    guidance=excluded.guidance,
    duration=excluded.duration,
    assigned_by=excluded.assigned_by,
    assigned_role=excluded.assigned_role,
    active=sa_homework_tasks.active,
    completed_at=sa_homework_tasks.completed_at,
    completed_by=sa_homework_tasks.completed_by,
    completed_role=sa_homework_tasks.completed_role,
    updated_at=CURRENT_TIMESTAMP;
END;

CREATE TRIGGER IF NOT EXISTS sa_student_guidance_homework_sync_update
AFTER UPDATE ON sa_student_guidance
BEGIN
  UPDATE sa_homework_tasks
     SET active=0, updated_at=CURRENT_TIMESTAMP
   WHERE guidance_id=NEW.id
     AND active=1
     AND length(trim(coalesce(NEW.homework,'')))=0;

  INSERT INTO sa_homework_tasks (
    guidance_id, student_id, class_id, source_type, source_id,
    subject, homework, guidance, duration, assigned_by, assigned_role,
    assigned_at, due_date, active, updated_at
  )
  SELECT
    NEW.id, NEW.student_id, NEW.class_id, NEW.source_type, NEW.source_id,
    NEW.subject, trim(NEW.homework), coalesce(NEW.guidance,''),
    coalesce(NEW.duration,''), coalesce(NEW.created_by,''),
    coalesce(NEW.created_role,''), coalesce(NEW.created_at,CURRENT_TIMESTAMP),
    date(datetime(coalesce(NEW.created_at,CURRENT_TIMESTAMP),'+3 hours','+30 minutes'),'+1 day'),
    1, CURRENT_TIMESTAMP
  WHERE length(trim(coalesce(NEW.homework,'')))>0
  ON CONFLICT(guidance_id) DO UPDATE SET
    student_id=excluded.student_id,
    class_id=excluded.class_id,
    source_type=excluded.source_type,
    source_id=excluded.source_id,
    subject=excluded.subject,
    homework=excluded.homework,
    guidance=excluded.guidance,
    duration=excluded.duration,
    assigned_by=excluded.assigned_by,
    assigned_role=excluded.assigned_role,
    active=sa_homework_tasks.active,
    completed_at=sa_homework_tasks.completed_at,
    completed_by=sa_homework_tasks.completed_by,
    completed_role=sa_homework_tasks.completed_role,
    updated_at=CURRENT_TIMESTAMP;
END;
