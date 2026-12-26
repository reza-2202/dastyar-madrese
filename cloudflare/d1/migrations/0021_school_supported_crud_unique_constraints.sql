-- Source-catalog UNIQUE constraints for the supported Stage 5 CRUD subset.
-- These partial expression indexes mirror live Supabase uniqueness while allowing
-- a later recreation after a tombstone. All writes still require backup authority
-- and a completed baseline; this migration alone does not enable teacher traffic.

CREATE UNIQUE INDEX IF NOT EXISTS idx_school_rows_attendance_student_class_date
  ON school_rows(
    json_extract(row_json, '$.student_id'),
    json_extract(row_json, '$.class_id'),
    json_extract(row_json, '$.date')
  )
  WHERE table_name='sa_attendance' AND is_deleted=0
    AND json_extract(row_json, '$.student_id') IS NOT NULL
    AND json_extract(row_json, '$.class_id') IS NOT NULL
    AND json_extract(row_json, '$.date') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_school_rows_competencies_student_name
  ON school_rows(
    json_extract(row_json, '$.student_id'),
    json_extract(row_json, '$.name')
  )
  WHERE table_name='sa_competencies' AND is_deleted=0
    AND json_extract(row_json, '$.student_id') IS NOT NULL
    AND json_extract(row_json, '$.name') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_school_rows_scores_student_subject
  ON school_rows(
    json_extract(row_json, '$.student_id'),
    json_extract(row_json, '$.subject')
  )
  WHERE table_name='sa_scores' AND is_deleted=0
    AND json_extract(row_json, '$.student_id') IS NOT NULL
    AND json_extract(row_json, '$.subject') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_school_rows_students_code
  ON school_rows(json_extract(row_json, '$.code'))
  WHERE table_name='sa_students' AND is_deleted=0
    AND json_extract(row_json, '$.code') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_school_rows_weekly_schedule_class_owner
  ON school_rows(
    json_extract(row_json, '$.class_id'),
    json_extract(row_json, '$.owner')
  )
  WHERE table_name='sa_weekly_schedules' AND is_deleted=0
    AND json_extract(row_json, '$.class_id') IS NOT NULL
    AND json_extract(row_json, '$.owner') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_school_rows_homework_tasks_guidance_id
  ON school_rows(json_extract(row_json, '$.guidance_id'))
  WHERE table_name='sa_homework_tasks' AND is_deleted=0
    AND json_extract(row_json, '$.guidance_id') IS NOT NULL;
