import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

test("auth display-name migration preserves existing users and defaults empty names", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`
      CREATE TABLE school_auth_users (
        user_id TEXT PRIMARY KEY,
        username_norm TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL
      );
      INSERT INTO school_auth_users(user_id,username_norm,password_hash)
      VALUES ('teacher-1','teacher.one','synthetic-hash');
    `);
    const migration = readFileSync(new URL("../../d1/migrations/0014_school_auth_display_name.sql", import.meta.url), "utf8");
    db.exec(migration);

    const columns = db.prepare("PRAGMA table_info(school_auth_users)").all();
    const displayName = columns.find(column => column.name === "display_name");
    assert.ok(displayName);
    assert.equal(displayName.notnull, 1);
    assert.equal(displayName.dflt_value, "''");

    const existing = db.prepare("SELECT display_name FROM school_auth_users WHERE user_id=?").get("teacher-1");
    assert.equal(existing.display_name, "");

    db.prepare("INSERT INTO school_auth_users(user_id,username_norm,password_hash) VALUES(?,?,?)")
      .run("manager-1", "manager", "synthetic-hash-2");
    const inserted = db.prepare("SELECT display_name FROM school_auth_users WHERE user_id=?").get("manager-1");
    assert.equal(inserted.display_name, "");
  } finally {
    db.close();
  }
});
