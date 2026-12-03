import test from "node:test";
import assert from "node:assert/strict";
import {
  PWA_RPC_CONTRACT,
  SOURCE_PUBLIC_RPC_CATALOG,
  PWA_REALTIME_CHANNEL,
  PWA_REALTIME_TABLES,
  LIVE_EDGE_FUNCTIONS
} from "../src/live-api-contract.js";

test("RPC inventory matches the ten live PWA functions and exact argument names", () => {
  assert.deepEqual(Object.keys(PWA_RPC_CONTRACT).sort(), [
    "get_parent_portal_package_mode",
    "get_teacher_parent_link_permission",
    "issue_sa_student_photo_token",
    "publish_parent_portal_package",
    "refresh_parent_portal_package",
    "sa_achievements_save",
    "sa_birthday_reminders_dismiss",
    "sa_birthday_reminders_list",
    "set_parent_portal_access",
    "set_teacher_parent_link_permission"
  ].sort());
  assert.deepEqual(PWA_RPC_CONTRACT.sa_birthday_reminders_dismiss, ["p_username", "p_password", "p_ids"]);
  assert.deepEqual(PWA_RPC_CONTRACT.sa_achievements_save, ["p_username", "p_password", "p_record"]);
});


test("complete source catalog accounts for all 23 public PostgreSQL functions", () => {
  assert.equal(SOURCE_PUBLIC_RPC_CATALOG.length, 23);
  assert.equal(new Set(SOURCE_PUBLIC_RPC_CATALOG.map(x => x.name)).size, 23);
  for (const name of Object.keys(PWA_RPC_CONTRACT)) {
    assert.ok(SOURCE_PUBLIC_RPC_CATALOG.some(x => x.name === name), `missing source catalog entry: ${name}`);
  }
  const trigger = SOURCE_PUBLIC_RPC_CATALOG.find(x => x.name === "sa_sync_homework_task_from_guidance");
  assert.deepEqual(trigger, { name: "sa_sync_homework_task_from_guidance", args: [], returns: "trigger", kind: "trigger" });
  assert.equal(SOURCE_PUBLIC_RPC_CATALOG.find(x => x.name === "sa_generate_daily_birthday_reminders").kind, "scheduled");
  assert.ok(SOURCE_PUBLIC_RPC_CATALOG.filter(x => x.kind === "credential-sensitive").every(x => x.args.includes("p_password")));
});

test("Realtime compatibility inventory is the exact 17-table PWA channel", () => {
  assert.equal(PWA_REALTIME_CHANNEL, "dastyar-school-dashboard-live-counters");
  assert.equal(PWA_REALTIME_TABLES.length, 17);
  assert.equal(new Set(PWA_REALTIME_TABLES).size, 17);
  assert.ok(PWA_REALTIME_TABLES.includes("sa_class_homework_feedback"));
  assert.ok(PWA_REALTIME_TABLES.includes("sa_achievements"));
});

test("live Edge Function inventory stays explicit", () => {
  assert.deepEqual(LIVE_EDGE_FUNCTIONS, [
    "student-photos",
    "award-certificate",
    "teacher-shared-inbox"
  ]);
});
