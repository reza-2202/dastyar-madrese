// Generated from read-only live Supabase public-schema metadata on 2026-12-02.
// This is a validation contract only; it does not implement routes or authorize access.
// Never add sa_users.password or token/bootstrap tables to generic PostgREST access.
export const PWA_API_TABLES = Object.freeze([
  "sa_activities",
  "sa_attendance",
  "sa_class_homework",
  "sa_class_homework_feedback",
  "sa_classes",
  "sa_competencies",
  "sa_discipline",
  "sa_documents",
  "sa_evaluations",
  "sa_finance",
  "sa_homework_feedback",
  "sa_homework_tasks",
  "sa_messages",
  "sa_parent_contacts",
  "sa_scores",
  "sa_student_guidance",
  "sa_students",
  "sa_users",
  "sa_weekly_schedules"
]);
export const PWA_API_SCHEMA = Object.freeze({
  "sa_activities": {
    "primaryKey": "id",
    "columns": [
      "id",
      "student_id",
      "class_id",
      "type",
      "subject",
      "weekday",
      "date",
      "level",
      "notes",
      "recorded_by",
      "created_at",
      "score",
      "teacher_group"
    ],
    "excludedColumns": []
  },
  "sa_attendance": {
    "primaryKey": "id",
    "columns": [
      "id",
      "student_id",
      "class_id",
      "date",
      "status",
      "recorded_by",
      "created_at",
      "weekday",
      "notice_approved",
      "notice_approved_by",
      "notice_approved_at"
    ],
    "excludedColumns": []
  },
  "sa_class_homework": {
    "primaryKey": "id",
    "columns": [
      "id",
      "class_id",
      "class_name",
      "title",
      "items",
      "assigned_by",
      "assigned_username",
      "assigned_at",
      "due_date",
      "active",
      "created_at",
      "updated_at"
    ],
    "excludedColumns": []
  },
  "sa_class_homework_feedback": {
    "primaryKey": "id",
    "columns": [
      "id",
      "task_id",
      "class_id",
      "student_id",
      "status",
      "comment",
      "teacher_username",
      "teacher_name",
      "created_at"
    ],
    "excludedColumns": []
  },
  "sa_classes": {
    "primaryKey": "id",
    "columns": [
      "id",
      "label",
      "grade",
      "section",
      "teacher_name",
      "teacher_user"
    ],
    "excludedColumns": []
  },
  "sa_competencies": {
    "primaryKey": "id",
    "columns": [
      "id",
      "student_id",
      "name",
      "level"
    ],
    "excludedColumns": []
  },
  "sa_discipline": {
    "primaryKey": "id",
    "columns": [
      "id",
      "student_id",
      "class_id",
      "date",
      "weekday",
      "details",
      "created_by",
      "created_role",
      "status",
      "approved_by",
      "approved_at",
      "decision_text",
      "created_at",
      "category",
      "feedback",
      "invite_date",
      "invite_time"
    ],
    "excludedColumns": []
  },
  "sa_documents": {
    "primaryKey": "id",
    "columns": [
      "id",
      "file_name",
      "title",
      "storage_path",
      "file_url",
      "mime_type",
      "file_size",
      "teacher_name",
      "teacher_username",
      "uploaded_at",
      "class_id",
      "class_name",
      "copies_count",
      "description",
      "exam_name",
      "exam_date",
      "papers_used",
      "print_sides",
      "print_status",
      "printed_at",
      "printed_by"
    ],
    "excludedColumns": []
  },
  "sa_evaluations": {
    "primaryKey": "id",
    "columns": [
      "id",
      "student_id",
      "class_id",
      "month",
      "subject",
      "weekday",
      "date",
      "score",
      "level",
      "notes",
      "recorded_by",
      "created_at"
    ],
    "excludedColumns": []
  },
  "sa_finance": {
    "primaryKey": "id",
    "columns": [
      "id",
      "student_id",
      "class_id",
      "date",
      "amount",
      "topic",
      "notes",
      "created_by",
      "created_role",
      "status",
      "approved_by",
      "approved_at",
      "approval_text",
      "created_at"
    ],
    "excludedColumns": []
  },
  "sa_homework_feedback": {
    "primaryKey": "id",
    "columns": [
      "id",
      "task_id",
      "student_id",
      "class_id",
      "status",
      "comment",
      "next_step",
      "teacher_username",
      "teacher_name",
      "created_at"
    ],
    "excludedColumns": []
  },
  "sa_homework_tasks": {
    "primaryKey": "id",
    "columns": [
      "id",
      "guidance_id",
      "student_id",
      "class_id",
      "source_type",
      "source_id",
      "subject",
      "homework",
      "guidance",
      "duration",
      "assigned_by",
      "assigned_role",
      "assigned_at",
      "due_date",
      "active",
      "created_at",
      "updated_at",
      "completed_at",
      "completed_by",
      "completed_role"
    ],
    "excludedColumns": []
  },
  "sa_messages": {
    "primaryKey": "id",
    "columns": [
      "id",
      "sender_name",
      "sender_username",
      "sender_role",
      "message_text",
      "audio_url",
      "created_at",
      "kind",
      "recipient_usernames",
      "class_ids",
      "class_labels",
      "share_enabled",
      "read_by",
      "from_user",
      "to_user",
      "body"
    ],
    "excludedColumns": []
  },
  "sa_parent_contacts": {
    "primaryKey": "id",
    "columns": [
      "id",
      "student_id",
      "class_id",
      "student_name",
      "phone",
      "date",
      "weekday",
      "contact_type",
      "subject",
      "result",
      "follow_up_date",
      "notes",
      "recorded_by",
      "created_at"
    ],
    "excludedColumns": []
  },
  "sa_scores": {
    "primaryKey": "id",
    "columns": [
      "id",
      "student_id",
      "subject",
      "score",
      "level",
      "updated_at"
    ],
    "excludedColumns": []
  },
  "sa_student_guidance": {
    "primaryKey": "id",
    "columns": [
      "id",
      "student_id",
      "class_id",
      "source_type",
      "source_id",
      "month",
      "subject",
      "guidance",
      "homework",
      "duration",
      "created_by",
      "created_role",
      "created_at",
      "updated_at"
    ],
    "excludedColumns": []
  },
  "sa_students": {
    "primaryKey": "id",
    "columns": [
      "id",
      "first_name",
      "last_name",
      "code",
      "class_id",
      "father_name",
      "created_at",
      "shad_phone",
      "emergency_phone_1",
      "emergency_phone_2",
      "emergency_phone_3",
      "nationality",
      "birth_date",
      "photo_path"
    ],
    "excludedColumns": []
  },
  "sa_users": {
    "primaryKey": "id",
    "columns": [
      "id",
      "username",
      "full_name",
      "role",
      "class_ids",
      "created_at"
    ],
    "excludedColumns": [
      "password"
    ]
  },
  "sa_weekly_schedules": {
    "primaryKey": "id",
    "columns": [
      "id",
      "class_id",
      "owner",
      "owner_name",
      "updated_at",
      "slots",
      "created_at"
    ],
    "excludedColumns": []
  }
});
export const BLOCKED_PWA_TABLES = Object.freeze({
  sa_parent_contacts: "not_a_live_supabase_relation"
});
export const FORBIDDEN_GENERIC_COLUMNS = Object.freeze({
  sa_users: Object.freeze(["password"]),
});
export const SENSITIVE_NON_PWA_TABLES = Object.freeze([
  "sa_shared_inbox_tokens",
  "sa_shared_inbox_bootstrap",
  "sa_student_photo_tokens",
  "sa_shared_inbox_files",
]);
