-- Preserve the exact parent-contact record shape used by the school PWA.
-- This relation was absent from the live Supabase public-schema inventory.
-- D1 keeps it as a native backup resource; do not assume it exists in Supabase
-- during failback. Keep the API registry disabled until auth/scope checks are wired.
CREATE TABLE IF NOT EXISTS sa_parent_contacts (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  student_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  weekday TEXT NOT NULL DEFAULT '',
  contact_type TEXT NOT NULL DEFAULT 'call',
  subject TEXT NOT NULL DEFAULT 'other',
  result TEXT NOT NULL DEFAULT 'answered',
  follow_up_date TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  recorded_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sa_parent_contacts_student_date_idx
  ON sa_parent_contacts(student_id, date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS sa_parent_contacts_class_date_idx
  ON sa_parent_contacts(class_id, date DESC, created_at DESC);
UPDATE school_api_schema_registry
SET storage_mode='typed_table', schema_version=2, enabled=0,
    notes='Typed D1 backup relation matching PWA parent-contact record shape; Supabase source relation absent in live inventory; failback mapping unresolved; API remains disabled pending authorization'
WHERE table_name='sa_parent_contacts';
