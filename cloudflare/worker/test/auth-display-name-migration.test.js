import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  new URL("../../d1/migrations/0014_school_auth_display_name.sql", import.meta.url),
  "utf8"
);

test("auth display-name migration is additive and preserves existing account rows", () => {
  assert.match(migration, /ALTER TABLE school_auth_users\s+ADD COLUMN display_name TEXT NOT NULL DEFAULT ''/i);
  assert.doesNotMatch(migration, /DROP TABLE|DROP COLUMN|DELETE FROM|TRUNCATE|UPDATE school_auth_users/i);
});

test("auth display-name migration does not change credentials or account authority", () => {
  assert.doesNotMatch(migration, /password_hash|password_salt|role\s*=|enabled\s*=/i);
  assert.match(migration, /DEFAULT ''/);
});
