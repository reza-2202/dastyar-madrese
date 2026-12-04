-- Lab-only correction for source-compatible weekly schedule JSON default.
-- Supabase public.sa_weekly_schedules.slots is JSONB NOT NULL DEFAULT '{}'::jsonb.
-- The PWA writes an object keyed by "<weekday>_<period>", not an array.
-- Preserve every existing row byte-for-byte; only correct the default for new rows.
-- Apply only to the isolated D1 schema lab until the Worker data gateway is approved.

CREATE TABLE sa_weekly_schedules__slots_default_fix (
  id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  owner TEXT NOT NULL,
  owner_name TEXT,
  updated_at TEXT,
  slots TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(slots)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE (class_id, owner)
);

INSERT INTO sa_weekly_schedules__slots_default_fix
  (id, class_id, owner, owner_name, updated_at, slots, created_at)
SELECT id, class_id, owner, owner_name, updated_at, slots, created_at
FROM sa_weekly_schedules;

DROP TABLE sa_weekly_schedules;
ALTER TABLE sa_weekly_schedules__slots_default_fix RENAME TO sa_weekly_schedules;
