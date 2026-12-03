-- Enable only the eight resources with a reviewed source-row codec, explicit
-- manager/teacher scope policy, and a D1 mirror uniqueness contract.
-- Read/write routes still require backup_active + baseline_complete gates.
-- This does not promote the standby or enable teacher traffic.
UPDATE school_api_schema_registry
SET enabled=1,
    notes='Stage 5 reviewed CRUD subset: source types/defaults/nullability, explicit role/class scope, and unique constraints; still gated by backup authority and verified baseline'
WHERE table_name IN (
  'sa_activities',
  'sa_attendance',
  'sa_classes',
  'sa_class_homework',
  'sa_class_homework_feedback',
  'sa_competencies',
  'sa_discipline',
  'sa_evaluations',
  'sa_finance',
  'sa_homework_feedback',
  'sa_homework_tasks',
  'sa_scores',
  'sa_students',
  'sa_weekly_schedules'
);
