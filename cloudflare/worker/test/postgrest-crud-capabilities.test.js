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

test("every table and every generic CRUD operation stays explicitly fail-closed", () => {
  for (const [table, capability] of Object.entries(POSTGREST_CRUD_CAPABILITIES)) {
    assert.equal(capability.status, "disabled", table);
    assert.equal(capability.insert, false, table);
    assert.equal(capability.update, false, table);
    assert.equal(capability.delete, false, table);
    assert.ok(capability.reasonCode, table);
    assert.ok(capability.reason, table);
  }
  assert.equal(POSTGREST_CRUD_CAPABILITY_SUMMARY.enabledTables, 0);
  assert.equal(POSTGREST_CRUD_CAPABILITY_SUMMARY.enabledOperations, 0);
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
