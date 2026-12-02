import test from "node:test";
import assert from "node:assert/strict";
import {
  PWA_API_TABLES,
  PWA_API_SCHEMA,
  BLOCKED_PWA_TABLES,
  FORBIDDEN_GENERIC_COLUMNS,
  SENSITIVE_NON_PWA_TABLES
} from "../src/live-api-schema.js";

test("verified live schema covers every existing PWA table and explicitly blocks the missing relation", () => {
  assert.equal(PWA_API_TABLES.length, 19);
  assert.equal(Object.keys(PWA_API_SCHEMA).length, 18);
  assert.equal(BLOCKED_PWA_TABLES.sa_parent_contacts, "relation_missing_from_live_public_schema");
  assert.equal(PWA_API_SCHEMA.sa_parent_contacts, undefined);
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
