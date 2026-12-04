import test from "node:test";
import assert from "node:assert/strict";
import {
  PWA_RPC_CAPABILITIES,
  PWA_RPC_CAPABILITY_SUMMARY
} from "../src/pwa-rpc-capabilities.js";

const LIVE_PWA_RPCS = [
  "issue_sa_student_photo_token",
  "sa_birthday_reminders_dismiss",
  "sa_birthday_reminders_list",
  "set_teacher_parent_link_permission",
  "get_teacher_parent_link_permission",
  "set_parent_portal_access",
  "publish_parent_portal_package",
  "get_parent_portal_package_mode",
  "refresh_parent_portal_package",
  "sa_achievements_save",
  "sa_achievements_list",
  "sa_achievements_delete",
  "sa_achievements_manager_hide",
  "sa_achievements_review"
];

test("all RPCs used by the existing PWA have an explicit fail-closed classification", () => {
  assert.deepEqual(Object.keys(PWA_RPC_CAPABILITIES).sort(), [...LIVE_PWA_RPCS].sort());
  for (const [name, capability] of Object.entries(PWA_RPC_CAPABILITIES)) {
    assert.equal(capability.status, "disabled", name);
    assert.ok(capability.reasonCode, name);
    assert.equal(capability.workerSessionRequired, true, name);
    assert.equal(capability.legacyBrowserCredentialsAccepted, false, name);
  }
});

test("achievement RPCs omitted from the first source scan stay blocked until individually audited", () => {
  for (const name of [
    "sa_achievements_list",
    "sa_achievements_delete",
    "sa_achievements_manager_hide",
    "sa_achievements_review"
  ]) {
    assert.equal(PWA_RPC_CAPABILITIES[name].contractReviewed, false, name);
    assert.equal(PWA_RPC_CAPABILITIES[name].status, "disabled", name);
  }
});

test("RPC capability summary cannot report readiness while every route is closed", () => {
  assert.deepEqual(PWA_RPC_CAPABILITY_SUMMARY, {
    total: 14,
    enabled: 0,
    disabled: 14,
    contractReviewed: 10
  });
});
