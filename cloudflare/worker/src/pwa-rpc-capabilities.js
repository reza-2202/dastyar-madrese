import { PWA_RPC_CONTRACT } from "./live-api-contract.js";

// Application RPC inventory for the existing school PWA.
// Source argument names are recorded for drift detection only. This registry
// deliberately does not implement or authorize any RPC.
const REASONS = Object.freeze({
  issue_sa_student_photo_token: "dedicated_photo_token_and_function_flow",
  sa_birthday_reminders_dismiss: "teacher_scoped_identity_and_dismissal_semantics",
  sa_birthday_reminders_list: "teacher_scoped_identity_and_read_semantics",
  set_teacher_parent_link_permission: "manager_only_mutation_and_audit",
  get_teacher_parent_link_permission: "authenticated_role_and_permission_read",
  set_parent_portal_access: "class_authorization_and_package_state",
  publish_parent_portal_package: "class_authorization_token_and_payload_limits",
  get_parent_portal_package_mode: "teacher_permission_and_class_scope",
  refresh_parent_portal_package: "class_authorization_mode_and_package_state",
  sa_achievements_save: "achievement_role_class_and_idempotency_rules",
  sa_achievements_list: "achievement_read_scope_and_row_visibility_not_audited",
  sa_achievements_delete: "achievement_delete_scope_and_audit_not_audited",
  sa_achievements_manager_hide: "manager_hide_semantics_not_audited",
  sa_achievements_review: "review_transition_and_award_side_effects_not_audited"
});

export const PWA_RPC_CAPABILITIES = Object.freeze(Object.fromEntries(
  Object.entries(PWA_RPC_CONTRACT).map(([name, args]) => [name, Object.freeze({
    status: "disabled",
    reasonCode: REASONS[name] || "capability_not_reviewed",
    sourceArgs: args,
    sourceSignatureVerified: true,
    authorizationParityVerified: false,
    workerSessionRequired: true,
    legacyBrowserCredentialsAccepted: false
  })])
));

export const PWA_RPC_CAPABILITY_SUMMARY = Object.freeze({
  total: Object.keys(PWA_RPC_CAPABILITIES).length,
  enabled: Object.values(PWA_RPC_CAPABILITIES).filter(value => value.status === "enabled").length,
  disabled: Object.values(PWA_RPC_CAPABILITIES).filter(value => value.status === "disabled").length,
  sourceSignatureVerified: Object.values(PWA_RPC_CAPABILITIES).filter(value => value.sourceSignatureVerified).length,
  authorizationParityVerified: Object.values(PWA_RPC_CAPABILITIES).filter(value => value.authorizationParityVerified).length
});
