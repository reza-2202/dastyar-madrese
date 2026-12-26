-- Mirror the two alternate UNIQUE conflict targets used by the live PWA.
-- Additive D1-only indexes over the JSON row documents. Tombstones are excluded
-- so a later legitimate re-create can reuse a previously deleted natural key.
-- This migration does not enable the API, change Supabase, or activate traffic.

CREATE UNIQUE INDEX IF NOT EXISTS idx_school_rows_homework_guidance_unique
  ON school_rows(json_extract(row_json, '$.guidance_id'))
  WHERE table_name='sa_homework_tasks'
    AND is_deleted=0
    AND json_extract(row_json, '$.guidance_id') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_school_rows_weekly_class_owner_unique
  ON school_rows(
    json_extract(row_json, '$.class_id'),
    json_extract(row_json, '$.owner')
  )
  WHERE table_name='sa_weekly_schedules'
    AND is_deleted=0
    AND json_extract(row_json, '$.class_id') IS NOT NULL
    AND json_extract(row_json, '$.owner') IS NOT NULL;
