-- School-only Cloudflare D1 bootstrap.
-- Additive and idempotent. Does not import or alter Supabase records.
-- Do not expose CRUD routes until authentication and authorization are implemented.

CREATE TABLE IF NOT EXISTS school_auth_users (
  user_id TEXT PRIMARY KEY,
  username_norm TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_kdf TEXT NOT NULL DEFAULT 'PBKDF2-SHA256',
  password_iterations INTEGER NOT NULL DEFAULT 310000,
  role TEXT NOT NULL CHECK(role IN ('manager','teacher')),
  class_scope_json TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  must_reset_password INTEGER NOT NULL DEFAULT 1 CHECK(must_reset_password IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS school_auth_sessions (
  session_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  last_seen_at TEXT,
  user_agent_hash TEXT,
  FOREIGN KEY(user_id) REFERENCES school_auth_users(user_id)
);
CREATE INDEX IF NOT EXISTS idx_school_auth_sessions_user ON school_auth_sessions(user_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_school_auth_sessions_expiry ON school_auth_sessions(expires_at);

CREATE TABLE IF NOT EXISTS school_auth_audit (
  event_id TEXT PRIMARY KEY,
  user_id TEXT,
  event_type TEXT NOT NULL,
  success INTEGER NOT NULL CHECK(success IN (0,1)),
  occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  detail_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_school_auth_audit_time ON school_auth_audit(occurred_at);

CREATE TABLE IF NOT EXISTS school_api_schema_registry (
  table_name TEXT PRIMARY KEY,
  storage_mode TEXT NOT NULL DEFAULT 'json_document',
  schema_version INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO school_api_schema_registry(table_name, notes) VALUES
 ('sa_activities','Not enabled; exact schema and authorization contract pending'),
 ('sa_attendance','Not enabled; exact schema and authorization contract pending'),
 ('sa_class_homework','Schema created from committed Supabase migration 20261127193000; API disabled pending authentication and tests'),
 ('sa_class_homework_feedback','Schema created from committed Supabase migration 20261127193000; API disabled pending authentication and tests'),
 ('sa_classes','Not enabled; exact schema and authorization contract pending'),
 ('sa_competencies','Not enabled; exact schema and authorization contract pending'),
 ('sa_discipline','Not enabled; exact schema and authorization contract pending'),
 ('sa_documents','Not enabled; storage contract pending'),
 ('sa_evaluations','Not enabled; exact schema and authorization contract pending'),
 ('sa_finance','Not enabled; manager-only authorization contract pending'),
 ('sa_homework_feedback','Schema created from committed Supabase migrations 20261127101215 and 20261127101942; API disabled pending authentication and tests'),
 ('sa_homework_tasks','Schema created from committed Supabase migrations 20261127101215, 20261127101942, and 20261127150414; API disabled pending authentication and tests'),
 ('sa_messages','Not enabled; exact schema and authorization contract pending'),
 ('sa_parent_contacts','Not enabled; privacy and authorization contract pending'),
 ('sa_scores','Not enabled; exact schema and authorization contract pending'),
 ('sa_student_guidance','Not enabled; exact schema and authorization contract pending'),
 ('sa_students','Not enabled; exact schema and authorization contract pending'),
 ('sa_users','Not enabled; must not copy legacy plaintext credentials'),
 ('sa_weekly_schedules','Not enabled; exact schema and authorization contract pending'),
 ('teacher-documents','Not enabled; storage contract pending');

CREATE TABLE IF NOT EXISTS sa_homework_tasks (
  id TEXT PRIMARY KEY,
  guidance_id TEXT NOT NULL UNIQUE,
  student_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  source_type TEXT,
  source_id TEXT,
  subject TEXT,
  homework TEXT NOT NULL,
  guidance TEXT,
  duration TEXT,
  assigned_by TEXT,
  assigned_role TEXT,
  assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  due_date TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TEXT,
  completed_by TEXT,
  completed_role TEXT
);
CREATE INDEX IF NOT EXISTS sa_homework_tasks_class_due_idx ON sa_homework_tasks(class_id, due_date, active);
CREATE INDEX IF NOT EXISTS sa_homework_tasks_student_idx ON sa_homework_tasks(student_id, assigned_at DESC);

CREATE TABLE IF NOT EXISTS sa_homework_feedback (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES sa_homework_tasks(id) ON DELETE RESTRICT,
  student_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('done','partial','not_done')),
  comment TEXT NOT NULL DEFAULT '',
  next_step TEXT NOT NULL DEFAULT '',
  teacher_username TEXT,
  teacher_name TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS sa_homework_feedback_task_idx ON sa_homework_feedback(task_id, created_at DESC);
CREATE INDEX IF NOT EXISTS sa_homework_feedback_student_idx ON sa_homework_feedback(student_id, created_at DESC);

CREATE TABLE IF NOT EXISTS sa_class_homework (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL,
  class_name TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT 'تکالیف امروز کلاس',
  items TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(items) AND json_type(items)='array'),
  assigned_by TEXT NOT NULL DEFAULT '',
  assigned_username TEXT NOT NULL DEFAULT '',
  assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  due_date TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS sa_class_homework_class_due_idx ON sa_class_homework(class_id, due_date DESC, assigned_at DESC);
CREATE INDEX IF NOT EXISTS sa_class_homework_assigned_idx ON sa_class_homework(assigned_at DESC);

CREATE TABLE IF NOT EXISTS sa_class_homework_feedback (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES sa_class_homework(id) ON DELETE RESTRICT,
  class_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('done','partial','not_done')),
  comment TEXT NOT NULL DEFAULT '',
  teacher_username TEXT NOT NULL DEFAULT '',
  teacher_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS sa_class_homework_feedback_task_idx ON sa_class_homework_feedback(task_id, student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS sa_class_homework_feedback_class_idx ON sa_class_homework_feedback(class_id, created_at DESC);
