-- Dastyar school failover schema laboratory
-- Generated from verified Supabase public schema metadata on 2026-12-01.
-- LAB ONLY: do not apply to production until frontend auth/API compatibility,
-- backup/restore, RLS replacement, and migration approval are complete.
-- No live rows, teacher credentials, tokens, or file contents are included.
-- sa_users.password is an empty legacy compatibility placeholder only;
-- authentication is intended to use school_auth_users password hashes.
-- auth.users was mapped to school_auth_users(user_id) for this isolated lab.

CREATE TABLE school_auth_users (
 user_id TEXT PRIMARY KEY NOT NULL,
 username_norm TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL,
 password_salt TEXT NOT NULL,
 password_kdf TEXT NOT NULL DEFAULT 'PBKDF2-SHA256',
 password_iterations INTEGER NOT NULL DEFAULT 310000,
 role TEXT NOT NULL CHECK(role IN ('manager','teacher')),
 class_scope_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(class_scope_json)),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 must_reset_password INTEGER NOT NULL DEFAULT 1 CHECK(must_reset_password IN (0,1)),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 last_login_at TEXT
);

CREATE TABLE "profiles" ("id" TEXT NOT NULL, "full_name" TEXT NOT NULL, "role" TEXT NOT NULL, "class_name" TEXT, "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY ("id"), CHECK (role IN ('manager', 'teacher')), FOREIGN KEY ("id") REFERENCES "school_auth_users" ("user_id") ON DELETE CASCADE);

CREATE TABLE sa_achievements (
 id TEXT PRIMARY KEY NOT NULL,
 student_id TEXT NOT NULL,
 class_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('recognition','nomination','nomination_request')),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','answered')),
 title TEXT NOT NULL,
 category TEXT,
 reason TEXT NOT NULL,
 source_section TEXT,
 source_record_id TEXT,
 created_by TEXT NOT NULL,
 created_by_username TEXT NOT NULL,
 created_role TEXT NOT NULL CHECK(created_role IN ('admin','teacher')),
 target_teacher_username TEXT,
 reviewed_by TEXT,
 reviewed_at TEXT,
 decision_text TEXT,
 award_type TEXT,
 medal_level TEXT CHECK(medal_level IS NULL OR medal_level IN ('bronze','silver','gold','special')),
 medal_image_url TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 date TEXT,
 manager_hidden INTEGER NOT NULL DEFAULT 0 CHECK(manager_hidden IN (0,1)),
 manager_hidden_by TEXT,
 manager_hidden_at TEXT,
 certificate_path TEXT
);

CREATE TABLE "sa_activities" (
 "id" TEXT NOT NULL,
 "student_id" TEXT NOT NULL,
 "class_id" TEXT NOT NULL,
 "type" TEXT,
 "subject" TEXT,
 "weekday" TEXT,
 "date" TEXT,
 "level" TEXT,
 "notes" TEXT,
 "recorded_by" TEXT,
 "created_at" TEXT DEFAULT CURRENT_TIMESTAMP,
 "score" REAL,
 "teacher_group" TEXT,
 PRIMARY KEY ("id")
);

CREATE TABLE "sa_attendance" (
 "id" TEXT NOT NULL,
 "student_id" TEXT NOT NULL,
 "class_id" TEXT NOT NULL,
 "date" TEXT NOT NULL,
 "status" TEXT NOT NULL,
 "recorded_by" TEXT,
 "created_at" TEXT DEFAULT CURRENT_TIMESTAMP,
 "weekday" TEXT,
 "notice_approved" INTEGER NOT NULL DEFAULT 0 CHECK ("notice_approved" IN (0,1)),
 "notice_approved_by" TEXT,
 "notice_approved_at" TEXT,
 PRIMARY KEY ("id"),
 UNIQUE ("student_id", "class_id", "date")
);

CREATE TABLE sa_class_homework (id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab',abs(random()) % 4 + 1,1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))), class_id TEXT NOT NULL, class_name TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT 'تکالیف امروز کلاس', items TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(items) AND json_type(items)='array'), assigned_by TEXT NOT NULL DEFAULT '', assigned_username TEXT NOT NULL DEFAULT '', assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, due_date TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE sa_class_homework_feedback (id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab',abs(random()) % 4 + 1,1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))), task_id TEXT NOT NULL REFERENCES sa_class_homework(id) ON DELETE RESTRICT, class_id TEXT NOT NULL, student_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('done','partial','not_done')), comment TEXT NOT NULL DEFAULT '', teacher_username TEXT NOT NULL DEFAULT '', teacher_name TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE "sa_classes" (
 "id" TEXT NOT NULL,
 "label" TEXT NOT NULL,
 "grade" TEXT NOT NULL,
 "section" TEXT NOT NULL,
 "teacher_name" TEXT,
 "teacher_user" TEXT,
 PRIMARY KEY ("id")
);

CREATE TABLE "sa_competencies" (
 "id" TEXT NOT NULL,
 "student_id" TEXT NOT NULL,
 "name" TEXT NOT NULL,
 "level" TEXT,
 PRIMARY KEY ("id"),
 UNIQUE ("student_id", "name")
);

CREATE TABLE "sa_discipline" (
 "id" TEXT NOT NULL,
 "student_id" TEXT NOT NULL,
 "class_id" TEXT NOT NULL,
 "date" TEXT NOT NULL,
 "weekday" TEXT,
 "details" TEXT NOT NULL,
 "created_by" TEXT,
 "created_role" TEXT,
 "status" TEXT NOT NULL DEFAULT 'pending',
 "approved_by" TEXT,
 "approved_at" TEXT,
 "decision_text" TEXT,
 "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "category" TEXT,
 "feedback" TEXT,
 "invite_date" TEXT,
 "invite_time" TEXT,
 PRIMARY KEY ("id")
);

CREATE TABLE "sa_documents" (
 "id" TEXT NOT NULL,
 "file_name" TEXT NOT NULL,
 "title" TEXT,
 "storage_path" TEXT NOT NULL,
 "file_url" TEXT NOT NULL,
 "mime_type" TEXT,
 "file_size" INTEGER,
 "teacher_name" TEXT,
 "teacher_username" TEXT,
 "uploaded_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "class_id" TEXT,
 "class_name" TEXT,
 "copies_count" INTEGER NOT NULL DEFAULT 1,
 "description" TEXT,
 "exam_name" TEXT,
 "exam_date" TEXT,
 "papers_used" INTEGER NOT NULL DEFAULT 1,
 "print_sides" TEXT NOT NULL DEFAULT 'single',
 "print_status" TEXT NOT NULL DEFAULT 'pending',
 "printed_at" TEXT,
 "printed_by" TEXT,
 PRIMARY KEY ("id")
);

CREATE TABLE "sa_evaluations" (
 "id" TEXT NOT NULL,
 "student_id" TEXT NOT NULL,
 "class_id" TEXT NOT NULL,
 "month" TEXT,
 "subject" TEXT,
 "weekday" TEXT,
 "date" TEXT,
 "score" REAL,
 "level" TEXT,
 "notes" TEXT,
 "recorded_by" TEXT,
 "created_at" TEXT DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("id")
);

CREATE TABLE "sa_finance" (
 "id" TEXT NOT NULL,
 "student_id" TEXT NOT NULL,
 "class_id" TEXT NOT NULL,
 "date" TEXT NOT NULL,
 "amount" REAL NOT NULL,
 "topic" TEXT NOT NULL,
 "notes" TEXT,
 "created_by" TEXT,
 "created_role" TEXT,
 "status" TEXT NOT NULL DEFAULT 'pending',
 "approved_by" TEXT,
 "approved_at" TEXT,
 "approval_text" TEXT,
 "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("id"),
 CHECK (amount > 0)
);

CREATE TABLE sa_homework_feedback (id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab',abs(random()) % 4 + 1,1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))), task_id TEXT NOT NULL REFERENCES sa_homework_tasks(id) ON DELETE RESTRICT, student_id TEXT NOT NULL, class_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('done','partial','not_done')), comment TEXT NOT NULL DEFAULT '', next_step TEXT NOT NULL DEFAULT '', teacher_username TEXT, teacher_name TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE sa_homework_tasks (id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab',abs(random()) % 4 + 1,1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))), guidance_id TEXT NOT NULL UNIQUE, student_id TEXT NOT NULL, class_id TEXT NOT NULL, source_type TEXT, source_id TEXT, subject TEXT, homework TEXT NOT NULL, guidance TEXT, duration TEXT, assigned_by TEXT, assigned_role TEXT, assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, due_date TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, completed_at TEXT, completed_by TEXT, completed_role TEXT);

CREATE TABLE "sa_messages" (
 "id" TEXT NOT NULL,
 "sender_name" TEXT,
 "sender_username" TEXT,
 "sender_role" TEXT,
 "message_text" TEXT,
 "audio_url" TEXT,
 "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "kind" TEXT NOT NULL DEFAULT 'chat',
 "recipient_usernames" TEXT NOT NULL DEFAULT '[]' CHECK (json_valid("recipient_usernames")),
 "class_ids" TEXT NOT NULL DEFAULT '[]' CHECK (json_valid("class_ids")),
 "class_labels" TEXT NOT NULL DEFAULT '[]' CHECK (json_valid("class_labels")),
 "share_enabled" INTEGER NOT NULL DEFAULT 0 CHECK ("share_enabled" IN (0,1)),
 "read_by" TEXT NOT NULL DEFAULT '[]' CHECK (json_valid("read_by")),
 "from_user" TEXT,
 "to_user" TEXT,
 "body" TEXT,
 PRIMARY KEY ("id")
);

CREATE TABLE "sa_parent_portal_packages" (
 "class_id" TEXT NOT NULL,
 "token" TEXT NOT NULL,
 "package" TEXT NOT NULL CHECK (json_valid("package")),
 "enabled" INTEGER NOT NULL DEFAULT 1 CHECK ("enabled" IN (0,1)),
 "expires_at" TEXT,
 "updated_by" TEXT,
 "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("class_id"),
 UNIQUE ("token")
);

CREATE TABLE "sa_scores" (
 "id" TEXT NOT NULL,
 "student_id" TEXT NOT NULL,
 "subject" TEXT NOT NULL,
 "score" REAL,
 "level" TEXT,
 "updated_at" TEXT DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("id"),
 UNIQUE ("student_id", "subject")
);

CREATE TABLE "sa_shared_inbox_bootstrap" (
 "id" INTEGER NOT NULL DEFAULT 1 CHECK ("id" IN (0,1)),
 "token_hash" TEXT NOT NULL,
 "used" INTEGER NOT NULL DEFAULT 0 CHECK ("used" IN (0,1)),
 "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "used_at" TEXT,
 PRIMARY KEY ("id"),
 CHECK (id = 1)
);

CREATE TABLE sa_shared_inbox_files (id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab',abs(random()) % 4 + 1,1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))), token_id TEXT NOT NULL REFERENCES sa_shared_inbox_tokens(id), teacher_username TEXT NOT NULL, teacher_name TEXT NOT NULL, class_ids TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(class_ids)), class_names TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(class_names)), file_name TEXT NOT NULL, storage_path TEXT NOT NULL UNIQUE, mime_type TEXT, file_size INTEGER NOT NULL DEFAULT 0, title TEXT, source TEXT NOT NULL DEFAULT 'share', status TEXT NOT NULL DEFAULT 'received' CHECK(status IN ('received','opened','printed','deleted')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE sa_shared_inbox_tokens (id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab',abs(random()) % 4 + 1,1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))), token_hash TEXT NOT NULL UNIQUE, role TEXT NOT NULL CHECK(role IN ('manager','teacher')), teacher_username TEXT, teacher_name TEXT, class_ids TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(class_ids)), active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, last_used_at TEXT, class_names TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(class_names)));

CREATE TABLE sa_student_guidance (
 id TEXT PRIMARY KEY NOT NULL,
 student_id TEXT NOT NULL,
 class_id TEXT NOT NULL,
 source_type TEXT NOT NULL,
 source_id TEXT,
 month TEXT,
 subject TEXT,
 guidance TEXT NOT NULL DEFAULT '',
 homework TEXT NOT NULL DEFAULT '',
 duration TEXT,
 created_by TEXT,
 created_role TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE sa_student_photo_tokens (id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab',abs(random()) % 4 + 1,1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))), token TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL, username TEXT NOT NULL, role TEXT NOT NULL, class_ids TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(class_ids) AND json_type(class_ids)='array'), expires_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now','+12 hours')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, last_used_at TEXT);

CREATE TABLE "sa_students" (
 "id" TEXT NOT NULL,
 "first_name" TEXT NOT NULL,
 "last_name" TEXT NOT NULL,
 "code" TEXT NOT NULL,
 "class_id" TEXT,
 "father_name" TEXT,
 "created_at" TEXT DEFAULT CURRENT_TIMESTAMP,
 "shad_phone" TEXT,
 "emergency_phone_1" TEXT,
 "emergency_phone_2" TEXT,
 "emergency_phone_3" TEXT,
 "nationality" TEXT,
 "birth_date" TEXT,
 "photo_path" TEXT,
 PRIMARY KEY ("id"),
 FOREIGN KEY ("class_id") REFERENCES "sa_classes" ("id"),
 UNIQUE ("code")
);

CREATE TABLE sa_teacher_parent_link_permission (
 id INTEGER PRIMARY KEY NOT NULL DEFAULT 1 CHECK(id=1),
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
 updated_by TEXT,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "sa_users" (
 "id" TEXT NOT NULL,
 "username" TEXT NOT NULL,
 "password" TEXT NOT NULL DEFAULT '',
 "full_name" TEXT NOT NULL,
 "role" TEXT NOT NULL,
 "class_ids" TEXT DEFAULT '[]' CHECK ("class_ids" IS NULL OR (json_valid("class_ids") AND json_type("class_ids")='array')),
 "created_at" TEXT DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("id"),
 CHECK (role IN ('admin', 'teacher')),
 UNIQUE ("username")
);

CREATE TABLE "sa_weekly_schedules" (
 "id" TEXT NOT NULL,
 "class_id" TEXT NOT NULL,
 "owner" TEXT NOT NULL,
 "owner_name" TEXT,
 "updated_at" TEXT,
 "slots" TEXT NOT NULL DEFAULT '{}' CHECK (json_valid("slots")),
 "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("id"),
 UNIQUE ("class_id", "owner")
);

CREATE TABLE "teacher_entries" ("id" INTEGER PRIMARY KEY AUTOINCREMENT, "teacher_id" TEXT NOT NULL, "entry_type" TEXT NOT NULL, "entry_date" TEXT NOT NULL, "student_name" TEXT, "subject" TEXT, "details" TEXT NOT NULL, "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY ("teacher_id") REFERENCES "profiles" ("id") ON DELETE CASCADE);

CREATE INDEX sa_achievements_class_status_idx ON sa_achievements(class_id, status, created_at DESC);

CREATE INDEX sa_achievements_student_date_idx ON sa_achievements(student_id, created_at DESC);

CREATE INDEX sa_class_homework_assigned_idx ON sa_class_homework(assigned_at DESC);

CREATE INDEX sa_class_homework_class_due_idx ON sa_class_homework(class_id, due_date DESC, assigned_at DESC);

CREATE INDEX sa_class_homework_feedback_class_idx ON sa_class_homework_feedback(class_id, created_at DESC);

CREATE INDEX sa_class_homework_feedback_task_idx ON sa_class_homework_feedback(task_id, student_id, created_at DESC);

CREATE INDEX sa_homework_feedback_student_idx ON sa_homework_feedback(student_id, created_at DESC);

CREATE INDEX sa_homework_feedback_task_idx ON sa_homework_feedback(task_id, created_at DESC);

CREATE INDEX sa_homework_tasks_class_due_idx ON sa_homework_tasks(class_id, due_date, active);

CREATE INDEX sa_homework_tasks_student_idx ON sa_homework_tasks(student_id, assigned_at DESC);

CREATE INDEX sa_messages_kind_created_at_idx ON sa_messages(kind, created_at DESC);

CREATE INDEX sa_student_guidance_class_source_idx ON sa_student_guidance(class_id, source_type, source_id);

CREATE INDEX sa_student_guidance_student_created_idx ON sa_student_guidance(student_id, created_at DESC);

CREATE INDEX teacher_entries_teacher_created_idx ON teacher_entries(teacher_id, created_at DESC);
