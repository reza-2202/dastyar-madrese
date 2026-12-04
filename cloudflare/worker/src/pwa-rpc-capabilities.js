// Application RPC inventory for the existing school PWA.
// This is a fail-closed capability registry, not an RPC implementation.
// Keep every PWA RPC disabled until its request, response, authorization,
// side effects, idempotency, and failback contract has executable coverage.

const blocked = (reasonCode, contractReviewed) => Object.freeze({
  status: "disabled",
  reasonCode,
  contractReviewed,
  workerSessionRequired: true,
  legacyBrowserCredentialsAccepted: false
});

export const PWA_RPC_CAPABILITIES = Object.freeze({
  issue_sa_student_photo_token: blocked("dedicated_photo_token_and_function_flow", true),
  sa_birthday_reminders_dismiss: blocked("teacher_scoped_identity_and_dismissal_semantics", true),
  sa_birthday_reminders_list: blocked("teacher_scoped_identity_and_read_semantics", true),
  set_teacher_parent_link_permission: blocked("manager_only_mutation_and_audit", true),
  get_teacher_parent_link_permission: blocked("authenticated_role_and_permission_read", true),
  set_parent_portal_access: blocked("class_authorization_and_package_state", true),
  publish_parent_portal_package: blocked("class_authorization_token_and_payload_limits", true),
  get_parent_portal_package_mode: blocked("teacher_permission_and_class_scope", true),
  refresh_parent_portal_package: blocked("class_authorization_mode_and_package_state", true),
  sa_achievements_save: blocked("achievement_role_class_and_idempotency_rules", true),
  sa_achievements_list: blocked("achievement_read_scope_not_yet_audited", false),
  sa_achievements_delete: blocked("achievement_delete_scope_not_yet_audited", false),
  sa_achievements_manager_hide: blocked("manager_hide_semantics_not_yet_audited", false),
  sa_achievements_review: blocked("review_transition_semantics_not_yet_audited", false)
});

export const PWA_RPC_CAPABILITY_SUMMARY = Object.freeze({
  total: Object.keys(PWA_RPC_CAPABILITIES).length,
  enabled: Object.values(PWA_RPC_CAPABILITIES).filter(value => value.status === "enabled").length,
  disabled: Object.values(PWA_RPC_CAPABILITIES).filter(value => value.status === "disabled").length,
  contractReviewed: Object.values(PWA_RPC_CAPABILITIES).filter(value => value.contractReviewed).length
});
