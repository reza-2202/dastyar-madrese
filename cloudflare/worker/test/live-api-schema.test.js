import test from "node:test";
import assert from "node:assert/strict";
import {
  PWA_API_TABLES,
  PWA_API_SCHEMA,
  BLOCKED_PWA_TABLES,
  FORBIDDEN_GENERIC_COLUMNS,
  SENSITIVE_NON_PWA_TABLES
} from "../src/live-api-schema.js";

test("backup schema covers every direct PWA table including locally modeled parent contacts", () => {
  assert.equal(PWA_API_TABLES.length, 19);
  assert.equal(Object.keys(PWA_API_SCHEMA).length, 19);
  assert.equal(BLOCKED_PWA_TABLES.sa_parent_contacts, "not_a_live_supabase_relation");
  assert.deepEqual(PWA_API_SCHEMA.sa_parent_contacts.columns, ["id","student_id","class_id","student_name","phone","date","weekday","contact_type","subject","result","follow_up_date","notes","recorded_by","created_at"]);
});

test("every registered resource has a primary key and unique column allowlist", () => {
  for (const [table, schema] of Object.entries(PWA_API_SCHEMA)) {
    assert.ok(PWA_API_TABLES.includes(table), table);
    assert.ok(schema.primaryKey, table);
    assert.ok(schema.columns.includes(schema.primaryKey), table);
    assert.equal(new Set(schema.columns).size, schema.columns.length, table);
  }
});

test("legacy plaintext password is excluded from generic sa_users access", () => {
  assert.ok(FORBIDDEN_GENERIC_COLUMNS.sa_users.includes("password"));
  assert.ok(!PWA_API_SCHEMA.sa_users.columns.includes("password"));
});

test("token and bootstrap tables stay outside the PWA generic API registry", () => {
  for (const table of SENSITIVE_NON_PWA_TABLES) {
    assert.ok(!PWA_API_TABLES.includes(table), table);
    assert.ok(!Object.hasOwn(PWA_API_SCHEMA, table), table);
  }
});
