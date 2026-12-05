import { PWA_API_SCHEMA } from "./live-api-schema.js";

// Stage 5 source-parity matrix. Only explicitly reviewed resources are enabled;
// partial capabilities retain their source workflow blockers as operation-level denials.
const reasons = Object.freeze({
  candidate: "source_parity_and_end_to_end_crud_not_yet_accepted",
  rpc: "source_rpc_role_and_business_rules_not_reproduced",
  trigger: "source_trigger_and_related_row_semantics_not_reproduced",
  storage: "storage_object_and_metadata_parity_not_reproduced",
  workflow: "manager_or_approval_workflow_not_reproduced",
  identity: "identity_and_auth_lifecycle_not_reproduced",
  messaging: "message_visibility_and_read_state_rules_not_reproduced",
  sensitive: "sensitive_token_or_bootstrap_resource_never_generic_crud",
  noncanonical: "not_a_live_supabase_relation",
  financePrecision: "finance_numeric_precision_contract_unresolved",
  accepted: "source_catalog_validation_authorization_and_journal_tests_passed",
  studentDelete: "student_delete_requires_award_certificate_edge_function_parity",
  homeworkTaskDelete: "homework_task_delete_requires_archive_workflow"
});

const blocked = Object.freeze({
  sa_achievements: "rpc",
  sa_documents: "storage",
  sa_messages: "messaging",
  sa_parent_contacts: "noncanonical",
  sa_student_guidance: "trigger",
  sa_users: "identity"
});

const sourceOnly = Object.freeze({
  sa_achievements: "rpc",
  sa_parent_portal_packages: "sensitive",
  sa_shared_inbox_bootstrap: "sensitive",
  sa_shared_inbox_files: "storage",
  sa_shared_inbox_tokens: "sensitive",
  sa_student_photo_tokens: "sensitive",
  sa_teacher_parent_link_permission: "identity"
});

const enabled = new Set([
  "sa_classes", "sa_students", "sa_homework_tasks", "sa_activities", "sa_attendance", "sa_class_homework", "sa_class_homework_feedback",
  "sa_competencies", "sa_discipline", "sa_evaluations", "sa_homework_feedback",
  "sa_scores", "sa_weekly_schedules"
]);

const deleteDisabled = new Set(["sa_students","sa_homework_tasks"]);
const entries = {};
for (const table of Object.keys(PWA_API_SCHEMA)) {
  const isEnabled = enabled.has(table);
  const reasonCode = isEnabled ? "accepted" : (blocked[table] || (table === "sa_finance" ? "financePrecision" : "candidate"));
  entries[table] = Object.freeze({
    status: isEnabled ? (deleteDisabled.has(table) ? "partial" : "enabled") : "disabled",
    insert: isEnabled,
    update: isEnabled,
    delete: isEnabled && !deleteDisabled.has(table),
    reasonCode: table === "sa_students" ? "studentDelete" :
      table === "sa_homework_tasks" ? "homeworkTaskDelete" : reasonCode,
    reason: reasons[table === "sa_students" ? "studentDelete" :
      table === "sa_homework_tasks" ? "homeworkTaskDelete" : reasonCode]
  });
}
for (const [table, reasonCode] of Object.entries(sourceOnly)) {
  entries[table] = Object.freeze({
    status: "disabled",
    insert: false,
    update: false,
    delete: false,
    reasonCode,
    reason: reasons[reasonCode]
  });
}

export const POSTGREST_CRUD_CAPABILITIES = Object.freeze(entries);
export const POSTGREST_CRUD_CAPABILITY_SUMMARY = Object.freeze({
  sourceCanonicalTables: 25,
  pwaSchemaEntries: Object.keys(PWA_API_SCHEMA).length,
  sourceOnlyEntries: Object.keys(sourceOnly).length,
  enabledTables: enabled.size,
  enabledOperations: enabled.size * 3 - deleteDisabled.size
});
