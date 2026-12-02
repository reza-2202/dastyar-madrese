// Verified from read-only inspection of the live PWA source and Supabase function catalog.
// Metadata contract only: no RPC or Realtime route is implemented by this file.
export const PWA_RPC_CONTRACT = Object.freeze({
  get_parent_portal_package_mode: Object.freeze(["p_class_id", "p_username", "p_password"]),
  get_teacher_parent_link_permission: Object.freeze(["p_username", "p_password"]),
  issue_sa_student_photo_token: Object.freeze(["p_username", "p_password"]),
  publish_parent_portal_package: Object.freeze(["p_class_id", "p_username", "p_password", "p_duration_hours", "p_package"]),
  refresh_parent_portal_package: Object.freeze(["p_class_id", "p_username", "p_password", "p_package"]),
  sa_achievements_save: Object.freeze(["p_username", "p_password", "p_record"]),
  sa_birthday_reminders_dismiss: Object.freeze(["p_username", "p_password", "p_ids"]),
  sa_birthday_reminders_list: Object.freeze(["p_username", "p_password"]),
  set_parent_portal_access: Object.freeze(["p_class_id", "p_username", "p_password", "p_enabled", "p_duration_hours"]),
  set_teacher_parent_link_permission: Object.freeze(["p_username", "p_password", "p_enabled"])
});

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
