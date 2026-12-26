import test from "node:test";
import assert from "node:assert/strict";
let DatabaseSync = null;
try { ({ DatabaseSync } = await import("node:sqlite")); } catch { /* Node 20 compatibility: SQLite integration tests are skipped. */ }
import { parsePostgrestReadRequest } from "../src/postgrest-query.js";
import { buildPostgrestReadQuery } from "../src/postgrest-read.js";

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE school_rows (
      table_name TEXT NOT NULL,
      row_id TEXT NOT NULL,
      row_json TEXT NOT NULL,
      is_deleted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (table_name,row_id)
    );
  `);
  const add = db.prepare("INSERT INTO school_rows(table_name,row_id,row_json,is_deleted) VALUES(?,?,?,?)");
  const put = (table, row, deleted = 0) => add.run(table, row.id, JSON.stringify(row), deleted);

  for (const row of [
    { id: "s-a1", class_id: "class-A", first_name: "A student" },
    { id: "s-a2", class_id: "class-A", first_name: "Another A" },
    { id: "s-b1", class_id: "class-B", first_name: "B student" },
    { id: "s-c1", class_id: "class-C", first_name: "C student" },
  ]) put("sa_students", row);
  put("sa_students", { id: "s-deleted", class_id: "class-A", first_name: "Deleted" }, 1);

  for (const row of [
    { id: "score-a", student_id: "s-a1", score: 18 },
    { id: "score-b", student_id: "s-b1", score: 19 },
    { id: "score-c", student_id: "s-c1", score: 20 },
  ]) put("sa_scores", row);
  for (const row of [
    { id: "fin-a", class_id: "class-A", amount: 100 },
    { id: "fin-b", class_id: "class-B", amount: 200 },
  ]) put("sa_finance", row);
  for (const row of [
    { id: "u-a", username: "teacher.a", password: "must-not-be-selected" },
    { id: "u-b", username: "teacher.b", password: "secret-b" },
    { id: "u-manager", username: "manager", password: "secret-manager" },
  ]) put("sa_users", row);
  for (const row of [
    { id: "doc-a", class_id: "class-A", teacher_username: "other.teacher", title: "Class A" },
    { id: "doc-b", class_id: "class-B", teacher_username: "teacher.a", title: "Own B doc" },
    { id: "doc-c", class_id: "class-C", teacher_username: "other.teacher", title: "Class C" },
  ]) put("sa_documents", row);
  for (const row of [
    { id: "week-a", class_id: "class-A", owner: "other.teacher", slots: [] },
    { id: "week-b", class_id: "class-B", owner: "teacher.a", slots: [] },
    { id: "week-c", class_id: "class-C", owner: "other.teacher", slots: [] },
  ]) put("sa_weekly_schedules", row);
  for (const row of [
    { id: "msg-sent", sender_username: "teacher.a", from_user: "teacher.a", to_user: "teacher.b", recipient_usernames: [], class_ids: [], message_text: "sent" },
    { id: "msg-to", sender_username: "teacher.b", from_user: "teacher.b", to_user: "teacher.a", recipient_usernames: [], class_ids: [], message_text: "to" },
    { id: "msg-recipient", sender_username: "teacher.b", from_user: "teacher.b", to_user: "teacher.c", recipient_usernames: ["teacher.a"], class_ids: [], message_text: "recipient" },
    { id: "msg-class-a", sender_username: "other.teacher", from_user: "other.teacher", to_user: "other.staff", recipient_usernames: [], class_ids: ["class-A"], message_text: "class A" },
    { id: "msg-class-b", sender_username: "other.teacher", from_user: "other.teacher", to_user: "other.staff", recipient_usernames: [], class_ids: ["class-B"], message_text: "class B" },
    { id: "msg-private", sender_username: "teacher.c", from_user: "teacher.c", to_user: "teacher.d", recipient_usernames: [], class_ids: [], message_text: "private" },
  ]) put("sa_messages", row);

  return db;
}

function read(db, table, auth, query = "") {
  const projection = {
    sa_students: "id,class_id", sa_scores: "id,student_id", sa_finance: "id",
    sa_users: "id,username", sa_documents: "id,class_id,teacher_username",
    sa_weekly_schedules: "id,class_id,owner",
    sa_messages: "id,sender_username,from_user,to_user,recipient_usernames,class_ids",
  }[table];
  const parsed = parsePostgrestReadRequest(
    "https://worker.test/rest/v1/" + table + "?select=" + projection + query
  );
  const statement = buildPostgrestReadQuery(parsed, auth);
  return db.prepare(statement.sql).all(...statement.params);
}

const teacherA = { role: "teacher", username: "teacher.a", classScope: ["class-A"] };
const teacherB = { role: "teacher", username: "teacher.z", classScope: ["class-B"] };
const manager = { role: "manager", username: "manager", classScope: [] };

test("SQLite execution proves disjoint teachers cannot read each other's student or score rows", { skip: !DatabaseSync }, () => {
  const db = fixture();
  try {
    assert.deepEqual(read(db, "sa_students", teacherA).map(x => x.id), ["s-a1", "s-a2"]);
    assert.deepEqual(read(db, "sa_students", teacherB).map(x => x.id), ["s-b1"]);
    assert.deepEqual(read(db, "sa_scores", teacherA).map(x => x.id), ["score-a"]);
    assert.deepEqual(read(db, "sa_scores", teacherB).map(x => x.id), ["score-b"]);
  } finally { db.close(); }
});

test("client filters cannot widen class scope even when they request another teacher's class", { skip: !DatabaseSync }, () => {
  const db = fixture();
  try {
    const rows = read(db, "sa_students", teacherA, "&class_id=in.(class-A,class-B,class-C)");
    assert.deepEqual(rows.map(x => x.id), ["s-a1", "s-a2"]);
  } finally { db.close(); }
});

test("teacher finance is denied while manager can read all school finance rows", { skip: !DatabaseSync }, () => {
  const db = fixture();
  try {
    assert.deepEqual(read(db, "sa_finance", teacherA), []);
    assert.deepEqual(read(db, "sa_finance", manager).map(x => x.id), ["fin-a", "fin-b"]);
  } finally { db.close(); }
});

test("teacher profile access is self-only and does not project the legacy password column", { skip: !DatabaseSync }, () => {
  const db = fixture();
  try {
    const rows = read(db, "sa_users", teacherA);
    assert.deepEqual(rows.map(x => x.username), ["teacher.a"]);
    assert.equal(Object.hasOwn(rows[0], "password"), false);
  } finally { db.close(); }
});

test("documents and schedules permit class rows or the same teacher's owned rows only", { skip: !DatabaseSync }, () => {
  const db = fixture();
  try {
    assert.deepEqual(read(db, "sa_documents", teacherA).map(x => x.id).sort(), ["doc-a", "doc-b"]);
    assert.deepEqual(read(db, "sa_weekly_schedules", teacherA).map(x => x.id).sort(), ["week-a", "week-b"]);
  } finally { db.close(); }
});

test("message access is limited to sender, direct recipient, explicit recipient list, or assigned class", { skip: !DatabaseSync }, () => {
  const db = fixture();
  try {
    assert.deepEqual(
      read(db, "sa_messages", teacherA).map(x => x.id).sort(),
      ["msg-class-a", "msg-recipient", "msg-sent", "msg-to"]
    );
    assert.deepEqual(
      read(db, "sa_messages", teacherB).map(x => x.id).sort(),
      ["msg-class-b"]
    );
  } finally { db.close(); }
});
