-- LOGICAL FULL BACKUP OF PERSONAL SCHOOL D1
-- Captured 2026-12-01 from the existing school D1 after the additive 0002/0003 migrations.
-- Includes all 39 user/application/infrastructure table definitions, 19 explicit indexes,
-- and all rows returned by SELECT * for every user table (21 rows total across 2 metadata tables).
-- All other 37 user tables were verified to contain zero rows.
-- No secrets, teacher passwords, authentication sessions, file bytes, or R2 objects are included;
-- the D1 itself had zero rows in the auth/session/data tables and no uploaded objects were exported.
-- This is a logical SQL backup assembled from sqlite_master + row queries because the
-- Cloudflare signed export URL could not be downloaded by the available tools.
-- It must be validated by restoring into a separate test database before being treated as recoverable.

-- Read-only schema snapshot of the existing personal-school D1.
-- Captured 2026-12-01 after the additive 0002/0003 school D1 hardening changes.
-- SCHEMA ONLY: no rows, credentials, tokens, file contents, or secrets included.
-- This is NOT a complete database backup and has NOT been restore-tested.
-- Do not apply this snapshot to production without a separately reviewed restore plan.

CREATE TABLE "profiles" ("id" TEXT NOT NULL, "full_name" TEXT NOT NULL, "role" TEXT NOT NULL, "class_name" TEXT, "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY ("id"));

CREATE TABLE "sa_achievements" ("id" TEXT, "student_id" TEXT NOT NULL, "class_id" TEXT NOT NULL, "kind" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'pending', "title" TEXT NOT NULL, "category" TEXT, "reason" TEXT NOT NULL, "source_section" TEXT, "source_record_id" TEXT, "created_by" TEXT NOT NULL, "created_by_username" TEXT NOT NULL, "created_role" TEXT NOT NULL, "target_teacher_username" TEXT, "reviewed_by" TEXT, "reviewed_at" TEXT, "decision_text" TEXT, "award_type" TEXT, "medal_level" TEXT, "medal_image_url" TEXT, "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, "date" TEXT, "manager_hidden" TEXT NOT NULL DEFAULT false, "manager_hidden_by" TEXT, "manager_hidden_at" TEXT, "certificate_path" TEXT, PRIMARY KEY ("id"));

CREATE TABLE "sa_activities" ("id" TEXT, "student_id" TEXT NOT NULL, "class_id" TEXT NOT NULL, "type" TEXT, "subject" TEXT, "weekday" TEXT, "date" TEXT, "level" TEXT, "notes" TEXT, "recorded_by" TEXT, "created_at" TEXT DEFAULT CURRENT_TIMESTAMP, "score" REAL, "teacher_group" TEXT, PRIMARY KEY ("id"));

CREATE TABLE "sa_attendance" ("id" TEXT, "student_id" TEXT NOT NULL, "class_id" TEXT NOT NULL, "date" TEXT NOT NULL, "status" TEXT NOT NULL, "recorded_by" TEXT, "created_at" TEXT DEFAULT CURRENT_TIMESTAMP, "weekday" TEXT, "notice_approved" TEXT NOT NULL DEFAULT false, "notice_approved_by" TEXT, "notice_approved_at" TEXT, PRIMARY KEY ("id"));

CREATE TABLE sa_class_homework (id TEXT PRIMARY KEY, class_id TEXT NOT NULL, class_name TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT 'تکالیف امروز کلاس', items TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(items) AND json_type(items)='array'), assigned_by TEXT NOT NULL DEFAULT '', assigned_username TEXT NOT NULL DEFAULT '', assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, due_date TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE sa_class_homework_feedback (id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES sa_class_homework(id) ON DELETE RESTRICT, class_id TEXT NOT NULL, student_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('done','partial','not_done')), comment TEXT NOT NULL DEFAULT '', teacher_username TEXT NOT NULL DEFAULT '', teacher_name TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE "sa_classes" ("id" TEXT, "label" TEXT NOT NULL, "grade" TEXT NOT NULL, "section" TEXT NOT NULL, "teacher_name" TEXT, "teacher_user" TEXT, PRIMARY KEY ("id"));

CREATE TABLE "sa_competencies" ("id" TEXT, "student_id" TEXT NOT NULL, "name" TEXT NOT NULL, "level" TEXT, PRIMARY KEY ("id"));

CREATE TABLE "sa_discipline" ("id" TEXT, "student_id" TEXT NOT NULL, "class_id" TEXT NOT NULL, "date" TEXT NOT NULL, "weekday" TEXT, "details" TEXT NOT NULL, "created_by" TEXT, "created_role" TEXT, "status" TEXT NOT NULL DEFAULT 'pending', "approved_by" TEXT, "approved_at" TEXT, "decision_text" TEXT, "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, "category" TEXT, "feedback" TEXT, "invite_date" TEXT, "invite_time" TEXT, PRIMARY KEY ("id"));

CREATE TABLE "sa_documents" ("id" TEXT, "file_name" TEXT NOT NULL, "title" TEXT, "storage_path" TEXT NOT NULL, "file_url" TEXT NOT NULL, "mime_type" TEXT, "file_size" INTEGER, "teacher_name" TEXT, "teacher_username" TEXT, "uploaded_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, "class_id" TEXT, "class_name" TEXT, "copies_count" INTEGER NOT NULL DEFAULT 1, "description" TEXT, "exam_name" TEXT, "exam_date" TEXT, "papers_used" INTEGER NOT NULL DEFAULT 1, "print_sides" TEXT NOT NULL DEFAULT 'single', "print_status" TEXT NOT NULL DEFAULT 'pending', "printed_at" TEXT, "printed_by" TEXT, PRIMARY KEY ("id"));

CREATE TABLE "sa_evaluations" ("id" TEXT, "student_id" TEXT NOT NULL, "class_id" TEXT NOT NULL, "month" TEXT, "subject" TEXT, "weekday" TEXT, "date" TEXT, "score" REAL, "level" TEXT, "notes" TEXT, "recorded_by" TEXT, "created_at" TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY ("id"));

CREATE TABLE "sa_finance" ("id" TEXT, "student_id" TEXT NOT NULL, "class_id" TEXT NOT NULL, "date" TEXT NOT NULL, "amount" REAL NOT NULL, "topic" TEXT NOT NULL, "notes" TEXT, "created_by" TEXT, "created_role" TEXT, "status" TEXT NOT NULL DEFAULT 'pending', "approved_by" TEXT, "approved_at" TEXT, "approval_text" TEXT, "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY ("id"));

CREATE TABLE sa_homework_feedback (id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES sa_homework_tasks(id) ON DELETE RESTRICT, student_id TEXT NOT NULL, class_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('done','partial','not_done')), comment TEXT NOT NULL DEFAULT '', next_step TEXT NOT NULL DEFAULT '', teacher_username TEXT, teacher_name TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE sa_homework_tasks (id TEXT PRIMARY KEY, guidance_id TEXT NOT NULL UNIQUE, student_id TEXT NOT NULL, class_id TEXT NOT NULL, source_type TEXT, source_id TEXT, subject TEXT, homework TEXT NOT NULL, guidance TEXT, duration TEXT, assigned_by TEXT, assigned_role TEXT, assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, due_date TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, completed_at TEXT, completed_by TEXT, completed_role TEXT);

CREATE TABLE "sa_messages" ("id" TEXT, "sender_name" TEXT, "sender_username" TEXT, "sender_role" TEXT, "message_text" TEXT, "audio_url" TEXT, "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, "kind" TEXT NOT NULL DEFAULT 'chat', "recipient_usernames" TEXT NOT NULL DEFAULT '[]', "class_ids" TEXT NOT NULL DEFAULT '[]', "class_labels" TEXT NOT NULL DEFAULT '[]', "share_enabled" TEXT NOT NULL DEFAULT false, "read_by" TEXT NOT NULL DEFAULT '[]', "from_user" TEXT, "to_user" TEXT, "body" TEXT, PRIMARY KEY ("id"));

CREATE TABLE "sa_parent_portal_packages" ("class_id" TEXT, "token" TEXT NOT NULL UNIQUE, "package" TEXT NOT NULL, "enabled" TEXT NOT NULL DEFAULT true, "expires_at" TEXT, "updated_by" TEXT, "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY ("class_id"));

CREATE TABLE "sa_scores" ("id" TEXT, "student_id" TEXT NOT NULL, "subject" TEXT NOT NULL, "score" REAL, "level" TEXT, "updated_at" TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY ("id"));

CREATE TABLE "sa_shared_inbox_bootstrap" ("id" TEXT DEFAULT true, "token_hash" TEXT NOT NULL, "used" TEXT NOT NULL DEFAULT false, "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, "used_at" TEXT, PRIMARY KEY ("id"));

CREATE TABLE "sa_shared_inbox_files" ("id" TEXT, "token_id" TEXT NOT NULL, "teacher_username" TEXT NOT NULL, "teacher_name" TEXT NOT NULL, "class_ids" TEXT NOT NULL DEFAULT '[]', "class_names" TEXT NOT NULL DEFAULT '[]', "file_name" TEXT NOT NULL, "storage_path" TEXT NOT NULL UNIQUE, "mime_type" TEXT, "file_size" INTEGER NOT NULL DEFAULT 0, "title" TEXT, "source" TEXT NOT NULL DEFAULT 'share', "status" TEXT NOT NULL DEFAULT 'received', "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY ("id"));

CREATE TABLE "sa_shared_inbox_tokens" ("id" TEXT, "token_hash" TEXT NOT NULL UNIQUE, "role" TEXT NOT NULL, "teacher_username" TEXT, "teacher_name" TEXT, "class_ids" TEXT NOT NULL DEFAULT '[]', "active" TEXT NOT NULL DEFAULT true, "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, "last_used_at" TEXT, "class_names" TEXT NOT NULL DEFAULT '[]', PRIMARY KEY ("id"));

CREATE TABLE "sa_student_guidance" ("id" TEXT, "student_id" TEXT NOT NULL, "class_id" TEXT NOT NULL, "source_type" TEXT NOT NULL, "source_id" TEXT, "month" TEXT, "subject" TEXT, "guidance" TEXT NOT NULL DEFAULT '', "homework" TEXT NOT NULL DEFAULT '', "duration" TEXT, "created_by" TEXT, "created_role" TEXT, "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY ("id"));

CREATE TABLE "sa_student_photo_tokens" ("id" TEXT, "token" TEXT NOT NULL UNIQUE, "user_id" TEXT NOT NULL, "username" TEXT NOT NULL, "role" TEXT NOT NULL, "class_ids" TEXT NOT NULL DEFAULT '[]', "expires_at" TEXT NOT NULL, "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, "last_used_at" TEXT, PRIMARY KEY ("id"));

CREATE TABLE "sa_students" ("id" TEXT, "first_name" TEXT NOT NULL, "last_name" TEXT NOT NULL, "code" TEXT NOT NULL UNIQUE, "class_id" TEXT, "father_name" TEXT, "created_at" TEXT DEFAULT CURRENT_TIMESTAMP, "shad_phone" TEXT, "emergency_phone_1" TEXT, "emergency_phone_2" TEXT, "emergency_phone_3" TEXT, "nationality" TEXT, "birth_date" TEXT, "photo_path" TEXT, PRIMARY KEY ("id"));

CREATE TABLE "sa_teacher_parent_link_permission" ("id" TEXT DEFAULT true, "enabled" TEXT NOT NULL DEFAULT false, "updated_by" TEXT, "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY ("id"));

CREATE TABLE "sa_users" ("id" TEXT, "username" TEXT NOT NULL UNIQUE, "password" TEXT NOT NULL, "full_name" TEXT NOT NULL, "role" TEXT NOT NULL, "class_ids" TEXT DEFAULT '[]', "created_at" TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY ("id"));

CREATE TABLE "sa_weekly_schedules" ("id" TEXT, "class_id" TEXT NOT NULL, "owner" TEXT NOT NULL, "owner_name" TEXT, "updated_at" TEXT, "slots" TEXT NOT NULL DEFAULT '[]', "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY ("id"));

CREATE TABLE school_api_schema_registry (table_name TEXT PRIMARY KEY, storage_mode TEXT NOT NULL DEFAULT 'json_document', schema_version INTEGER NOT NULL DEFAULT 1, enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)), notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE school_api_test_records(id TEXT PRIMARY KEY,label TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE school_auth_audit (event_id TEXT PRIMARY KEY, user_id TEXT, event_type TEXT NOT NULL, success INTEGER NOT NULL CHECK(success IN (0,1)), occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, detail_json TEXT);

CREATE TABLE school_auth_rate_limits (fingerprint TEXT PRIMARY KEY NOT NULL, window_started_at INTEGER NOT NULL, attempts INTEGER NOT NULL CHECK(attempts >= 0), updated_at INTEGER NOT NULL);

CREATE TABLE school_auth_sessions (session_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, expires_at TEXT NOT NULL, revoked_at TEXT, last_seen_at TEXT, user_agent_hash TEXT, FOREIGN KEY(user_id) REFERENCES school_auth_users(user_id));

CREATE TABLE school_auth_users (user_id TEXT PRIMARY KEY, username_norm TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, password_kdf TEXT NOT NULL DEFAULT 'PBKDF2-SHA256', password_iterations INTEGER NOT NULL DEFAULT 310000, role TEXT NOT NULL CHECK(role IN ('manager','teacher')), class_scope_json TEXT NOT NULL DEFAULT '[]', enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)), must_reset_password INTEGER NOT NULL DEFAULT 1 CHECK(must_reset_password IN (0,1)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, last_login_at TEXT);

CREATE TABLE school_change_journal (change_id TEXT PRIMARY KEY, source_device TEXT NOT NULL, table_name TEXT NOT NULL, row_id TEXT NOT NULL, operation TEXT NOT NULL CHECK(operation IN ('insert','update','delete')), payload_json TEXT, occurred_at TEXT NOT NULL, received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, sync_status TEXT NOT NULL DEFAULT 'pending' CHECK(sync_status IN ('pending','applied','conflict','rejected')), payload_hash TEXT);

CREATE TABLE school_migration_state (id INTEGER PRIMARY KEY CHECK(id=1), baseline_started_at TEXT, baseline_source TEXT, baseline_complete INTEGER NOT NULL DEFAULT 0, return_sync_started_at TEXT, return_sync_completed_at TEXT, last_change_cursor TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE school_rows (
   table_name TEXT NOT NULL,
   row_id TEXT NOT NULL,
   row_json TEXT NOT NULL,
   source_updated_at TEXT,
   PRIMARY KEY (table_name, row_id)
 );

CREATE TABLE school_sync_log (
   id TEXT PRIMARY KEY,
   table_name TEXT NOT NULL,
   operation TEXT NOT NULL,
   row_id TEXT NOT NULL,
   payload_hash TEXT,
   applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
 );

CREATE TABLE school_sync_meta (
   key TEXT PRIMARY KEY,
   value TEXT NOT NULL,
   updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
 );

CREATE TABLE school_test_probe (id TEXT PRIMARY KEY, label TEXT, revision INTEGER);

CREATE TABLE "teacher_entries" ("id" INTEGER PRIMARY KEY AUTOINCREMENT, "teacher_id" TEXT NOT NULL, "entry_type" TEXT NOT NULL, "entry_date" TEXT NOT NULL, "student_name" TEXT, "subject" TEXT, "details" TEXT NOT NULL, "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE INDEX idx_school_auth_audit_occurred ON school_auth_audit(occurred_at);

CREATE INDEX idx_school_auth_audit_time ON school_auth_audit(occurred_at);

CREATE INDEX idx_school_auth_rate_limits_updated ON school_auth_rate_limits(updated_at);

CREATE INDEX idx_school_auth_sessions_expiry ON school_auth_sessions(expires_at);

CREATE INDEX idx_school_auth_sessions_user ON school_auth_sessions(user_id, expires_at);

CREATE INDEX idx_school_auth_sessions_user_active ON school_auth_sessions(user_id, revoked_at, expires_at);

CREATE INDEX idx_school_change_journal_received ON school_change_journal(received_at);

CREATE INDEX idx_school_change_journal_status_cursor ON school_change_journal(sync_status, change_id, received_at);

CREATE INDEX idx_school_change_pending ON school_change_journal(sync_status, received_at);

CREATE INDEX idx_school_change_row ON school_change_journal(table_name, row_id, occurred_at);

CREATE INDEX idx_school_rows_table ON school_rows(table_name);

CREATE INDEX sa_class_homework_assigned_idx ON sa_class_homework(assigned_at DESC);

CREATE INDEX sa_class_homework_class_due_idx ON sa_class_homework(class_id,due_date DESC,assigned_at DESC);

CREATE INDEX sa_class_homework_feedback_class_idx ON sa_class_homework_feedback(class_id,created_at DESC);

CREATE INDEX sa_class_homework_feedback_task_idx ON sa_class_homework_feedback(task_id,student_id,created_at DESC);

CREATE INDEX sa_homework_feedback_student_idx ON sa_homework_feedback(student_id,created_at DESC);

CREATE INDEX sa_homework_feedback_task_idx ON sa_homework_feedback(task_id,created_at DESC);

CREATE INDEX sa_homework_tasks_class_due_idx ON sa_homework_tasks(class_id,due_date,active);

CREATE INDEX sa_homework_tasks_student_idx ON sa_homework_tasks(student_id,assigned_at DESC);


-- DATA ROWS
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_activities', 'json_document', 1, 0, 'Not enabled; exact schema and authorization contract pending', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_attendance', 'json_document', 1, 0, 'Not enabled; exact schema and authorization contract pending', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_class_homework', 'json_document', 2, 0, 'Schema created from committed Supabase migration 20261127193000; API remains disabled pending auth and tests', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_class_homework_feedback', 'json_document', 2, 0, 'Schema created from committed Supabase migration 20261127193000; API remains disabled pending auth and tests', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_classes', 'json_document', 1, 0, 'Not enabled; exact schema and authorization contract pending', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_competencies', 'json_document', 1, 0, 'Not enabled; exact schema and authorization contract pending', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_discipline', 'json_document', 1, 0, 'Not enabled; exact schema and authorization contract pending', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_documents', 'json_document', 1, 0, 'Not enabled; storage contract pending', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_evaluations', 'json_document', 1, 0, 'Not enabled; exact schema and authorization contract pending', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_finance', 'json_document', 1, 0, 'Not enabled; manager-only authorization contract pending', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_homework_feedback', 'json_document', 2, 0, 'Schema created from committed Supabase migration 20261127101215; API remains disabled pending auth and tests', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_homework_tasks', 'json_document', 2, 0, 'Schema matches committed migrations 20261127101215, 20261127101942, and 20261127150414; includes completed_at/completed_by/completed_role; API disabled pending authentication and integration tests', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_messages', 'json_document', 1, 0, 'Not enabled; exact schema and authorization contract pending', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_parent_contacts', 'json_document', 1, 0, 'Not enabled; privacy and authorization contract pending', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_scores', 'json_document', 1, 0, 'Not enabled; exact schema and authorization contract pending', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_student_guidance', 'json_document', 1, 0, 'Not enabled; exact schema and authorization contract pending', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_students', 'json_document', 1, 0, 'Not enabled; exact schema and authorization contract pending', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_users', 'json_document', 1, 0, 'Not enabled; must not copy legacy plaintext credentials', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('sa_weekly_schedules', 'json_document', 1, 0, 'Not enabled; exact schema and authorization contract pending', '2026-11-30 16:41:22');
INSERT INTO "school_api_schema_registry" ("table_name", "storage_mode", "schema_version", "enabled", "notes", "created_at") VALUES ('teacher-documents', 'json_document', 1, 0, 'Not enabled; storage contract pending', '2026-11-30 16:41:22');
INSERT INTO "school_migration_state" ("id", "baseline_started_at", "baseline_source", "baseline_complete", "return_sync_started_at", "return_sync_completed_at", "last_change_cursor", "updated_at") VALUES (1, NULL, NULL, 0, NULL, NULL, NULL, '2026-11-30 15:34:32');
