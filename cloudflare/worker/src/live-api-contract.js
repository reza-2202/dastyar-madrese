// Verified from read-only inspection of the live PWA source and Supabase function catalog.
// Metadata contract only: no RPC or Realtime route is implemented by this file.
export const PWA_RPC_CONTRACT = Object.freeze({
  get_parent_portal_package_mode: Object.freeze(["p_class_id", "p_username", "p_password"]),
  get_teacher_parent_link_permission: Object.freeze(["p_username", "p_password"]),
  issue_sa_student_photo_token: Object.freeze(["p_username", "p_password"]),
  publish_parent_portal_package: Object.freeze(["p_class_id", "p_username", "p_password", "p_duration_hours", "p_package"]),
  refresh_parent_portal_package: Object.freeze(["p_class_id", "p_username", "p_password", "p_package"]),
  sa_achievements_delete: Object.freeze(["p_username", "p_password", "p_id"]),
  sa_achievements_list: Object.freeze(["p_username", "p_password"]),
  sa_achievements_manager_hide: Object.freeze(["p_username", "p_password", "p_id", "p_hidden"]),
  sa_achievements_review: Object.freeze(["p_username", "p_password", "p_id", "p_status", "p_decision_text", "p_award_type", "p_medal_level", "p_medal_image_url"]),
  sa_achievements_save: Object.freeze(["p_username", "p_password", "p_record"]),
  sa_birthday_reminders_dismiss: Object.freeze(["p_username", "p_password", "p_ids"]),
  sa_birthday_reminders_list: Object.freeze(["p_username", "p_password"]),
  set_parent_portal_access: Object.freeze(["p_class_id", "p_username", "p_password", "p_enabled", "p_duration_hours"]),
  set_teacher_parent_link_permission: Object.freeze(["p_username", "p_password", "p_enabled"])
});



// Complete read-only catalog inventory (23 public PostgreSQL functions).
// This is an audit contract, not an implementation or permission to expose these
// routines through the Worker. Trigger/scheduler helpers are not browser RPCs.
export const SOURCE_PUBLIC_RPC_CATALOG = Object.freeze([
  { name: "consume_sa_shared_inbox_bootstrap", args: ["p_bootstrap_hash", "p_new_token_hash"], returns: "boolean", kind: "internal" },
  { name: "dastyar_parent_portal_authorized", args: ["p_class_id", "p_username", "p_password"], returns: "boolean", kind: "credential-sensitive" },
  { name: "get_parent_portal_package", args: ["p_token"], returns: "jsonb", kind: "token-sensitive" },
  { name: "get_parent_portal_package_mode", args: ["p_class_id", "p_username", "p_password"], returns: "jsonb", kind: "credential-sensitive" },
  { name: "get_teacher_parent_link_permission", args: ["p_username", "p_password"], returns: "jsonb", kind: "credential-sensitive" },
  { name: "is_manager", args: [], returns: "boolean", kind: "session-context" },
  { name: "issue_sa_student_photo_token", args: ["p_username", "p_password"], returns: "text", kind: "credential-sensitive" },
  { name: "publish_parent_portal_package", args: ["p_class_id", "p_username", "p_password", "p_duration_hours", "p_package"], returns: "jsonb", kind: "credential-sensitive" },
  { name: "refresh_parent_portal_package", args: ["p_class_id", "p_username", "p_password", "p_package"], returns: "jsonb", kind: "credential-sensitive" },
  { name: "rotate_sa_shared_inbox_teacher_token", args: ["p_token_hash", "p_teacher_username", "p_teacher_name", "p_class_ids", "p_class_names"], returns: "uuid", kind: "token-sensitive" },
  { name: "sa_achievements_auth", args: ["p_username", "p_password"], returns: "sa_users", kind: "credential-sensitive" },
  { name: "sa_achievements_delete", args: ["p_username", "p_password", "p_id"], returns: "jsonb", kind: "credential-sensitive" },
  { name: "sa_achievements_list", args: ["p_username", "p_password"], returns: "jsonb", kind: "credential-sensitive" },
  { name: "sa_achievements_manager_hide", args: ["p_username", "p_password", "p_id", "p_hidden"], returns: "jsonb", kind: "credential-sensitive" },
  { name: "sa_achievements_review", args: ["p_username", "p_password", "p_id", "p_status", "p_decision_text", "p_award_type", "p_medal_level", "p_medal_image_url"], returns: "jsonb", kind: "credential-sensitive" },
  { name: "sa_achievements_save", args: ["p_username", "p_password", "p_record"], returns: "jsonb", kind: "credential-sensitive" },
  { name: "sa_birthday_reminders_dismiss", args: ["p_username", "p_password", "p_ids"], returns: "integer", kind: "credential-sensitive" },
  { name: "sa_birthday_reminders_list", args: ["p_username", "p_password"], returns: "table", kind: "credential-sensitive" },
  { name: "sa_generate_daily_birthday_reminders", args: [], returns: "integer", kind: "scheduled" },
  { name: "sa_gregorian_to_jalali_parts", args: ["p_date"], returns: "table", kind: "pure-helper" },
  { name: "sa_sync_homework_task_from_guidance", args: [], returns: "trigger", kind: "trigger" },
  { name: "set_parent_portal_access", args: ["p_class_id", "p_username", "p_password", "p_enabled", "p_duration_hours"], returns: "jsonb", kind: "credential-sensitive" },
  { name: "set_teacher_parent_link_permission", args: ["p_username", "p_password", "p_enabled"], returns: "jsonb", kind: "credential-sensitive" }
].map(entry => Object.freeze({ ...entry, args: Object.freeze(entry.args) })));

export const PWA_REALTIME_CHANNEL = "dastyar-school-dashboard-live-counters";
export const PWA_REALTIME_TABLES = Object.freeze([
  "sa_documents", "sa_activities", "sa_evaluations", "sa_discipline",
  "sa_attendance", "sa_scores", "sa_competencies", "sa_finance",
  "sa_student_guidance", "sa_students", "sa_classes", "sa_achievements",
  "sa_messages", "sa_homework_tasks", "sa_homework_feedback",
  "sa_class_homework", "sa_class_homework_feedback"
]);

export const LIVE_EDGE_FUNCTIONS = Object.freeze([
  "student-photos",
  "award-certificate",
  "teacher-shared-inbox"
]);
