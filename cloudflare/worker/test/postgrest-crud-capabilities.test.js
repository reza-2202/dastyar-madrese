import test from "node:test";
import assert from "node:assert/strict";
import { PWA_API_SCHEMA } from "../src/live-api-schema.js";
import {
  POSTGREST_CRUD_CAPABILITIES,
  POSTGREST_CRUD_CAPABILITY_SUMMARY
} from "../src/postgrest-crud-capabilities.js";

test("Stage 5 CRUD matrix explicitly classifies all 25 canonical source tables plus the D1-only legacy alias", () => {
  const entries = POSTGREST_CRUD_CAPABILITIES;
  const pwaTables = Object.keys(PWA_API_SCHEMA);
  assert.equal(pwaTables.length, 19);
  for (const table of pwaTables) assert.ok(entries[table], `missing PWA classification: ${table}`);
  assert.equal(Object.keys(entries).length, 26);
  assert.equal(POSTGREST_CRUD_CAPABILITY_SUMMARY.sourceCanonicalTables, 25);
  assert.equal(POSTGREST_CRUD_CAPABILITY_SUMMARY.pwaSchemaEntries, 19);
  assert.equal(POSTGREST_CRUD_CAPABILITY_SUMMARY.sourceOnlyEntries, 7);
});

test("only thirteen reviewed resources expose CRUD; finance remains blocked by numeric precision", () => {
  const enabled = new Set([
    "sa_classes", "sa_students", "sa_homework_tasks", "sa_activities", "sa_attendance", "sa_class_homework", "sa_class_homework_feedback",
    "sa_competencies", "sa_discipline", "sa_evaluations", "sa_homework_feedback",
    "sa_scores", "sa_weekly_schedules"
  ]);
  for (const [table, capability] of Object.entries(POSTGREST_CRUD_CAPABILITIES)) {
    const expected = enabled.has(table);
    assert.equal(capability.status, expected ? (["sa_students","sa_homework_tasks"].includes(table) ? "partial" : "enabled") : "disabled", table);
    assert.equal(capability.insert, expected, table);
    assert.equal(capability.update, expected, table);
    assert.equal(capability.delete, expected && !["sa_students","sa_homework_tasks"].includes(table), table);
    assert.ok(capability.reasonCode, table);
    assert.ok(capability.reason, table);
  }
  assert.equal(POSTGREST_CRUD_CAPABILITY_SUMMARY.enabledTables, 13);
  assert.equal(POSTGREST_CRUD_CAPABILITY_SUMMARY.enabledOperations, 37);
});

test("core school workflows are explicitly distinguished from blocked dependent services", () => {
  for (const table of [
    "sa_attendance", "sa_evaluations", "sa_discipline",
    "sa_scores", "sa_competencies", "sa_class_homework",
    "sa_class_homework_feedback", "sa_homework_tasks", "sa_homework_feedback"
  ]) {
    assert.ok(["enabled", "partial"].includes(POSTGREST_CRUD_CAPABILITIES[table]?.status), table);
  }

  assert.equal(POSTGREST_CRUD_CAPABILITIES.sa_finance.status, "disabled");
  assert.equal(POSTGREST_CRUD_CAPABILITIES.sa_finance.reasonCode, "financePrecision");

  // A report card is a derived view over mirrored records, not an independent
  // table. Its end-to-end rendering is still unverified.
  assert.equal(POSTGREST_CRUD_CAPABILITIES.sa_documents.status, "disabled");
  assert.equal(POSTGREST_CRUD_CAPABILITIES.sa_documents.reasonCode, "storage");
  assert.equal(POSTGREST_CRUD_CAPABILITIES.sa_messages.status, "disabled");
  assert.equal(POSTGREST_CRUD_CAPABILITIES.sa_messages.reasonCode, "messaging");
  assert.equal(POSTGREST_CRUD_CAPABILITIES.sa_users.status, "disabled");
  assert.equal(POSTGREST_CRUD_CAPABILITIES.sa_users.reasonCode, "identity");
});

test("noncanonical and sensitive resources have explicit non-generic classifications", () => {
  assert.equal(POSTGREST_CRUD_CAPABILITIES.sa_parent_contacts.reasonCode, "noncanonical");
  for (const table of [
    "sa_parent_portal_packages",
    "sa_shared_inbox_bootstrap",
    "sa_shared_inbox_tokens",
    "sa_student_photo_tokens"
  ]) {
    assert.equal(POSTGREST_CRUD_CAPABILITIES[table].reasonCode, "sensitive");
  }
  assert.equal(POSTGREST_CRUD_CAPABILITIES.sa_shared_inbox_files.reasonCode, "storage");
});
