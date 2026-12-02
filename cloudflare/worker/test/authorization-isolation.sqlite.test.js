import test from "node:test";
import assert from "node:assert/strict";
let DatabaseSync = null;
try { ({ DatabaseSync } = await import("node:sqlite")); } catch { /* Node 20 compatibility: SQLite integration tests are skipped. */ }
import { parsePostgrestReadRequest } from "../src/postgrest-query.js";
import { buildPostgrestReadQuery } from "../src/postgrest-read.js";

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE sa_students (id TEXT PRIMARY KEY, class_id TEXT, first_name TEXT);
    CREATE TABLE sa_scores (id TEXT PRIMARY KEY, student_id TEXT, score INTEGER);
    CREATE TABLE sa_finance (id TEXT PRIMARY KEY, class_id TEXT, amount INTEGER);
    CREATE TABLE sa_users (id TEXT PRIMARY KEY, username TEXT, password TEXT);
    CREATE TABLE sa_documents (id TEXT PRIMARY KEY, class_id TEXT, teacher_username TEXT, title TEXT);
    CREATE TABLE sa_weekly_schedules (id TEXT PRIMARY KEY, class_id TEXT, owner TEXT, slots TEXT);
    CREATE TABLE sa_messages (
      id TEXT PRIMARY KEY, sender_username TEXT, from_user TEXT, to_user TEXT,
      recipient_usernames TEXT, class_ids TEXT, message_text TEXT
    );
    INSERT INTO sa_students VALUES
      ('s-a1','class-A','A student'), ('s-a2','class-A','Another A'),
      ('s-b1','class-B','B student'), ('s-c1','class-C','C student');
    INSERT INTO sa_scores VALUES
      ('score-a','s-a1',18), ('score-b','s-b1',19), ('score-c','s-c1',20);
    INSERT INTO sa_finance VALUES
      ('fin-a','class-A',100), ('fin-b','class-B',200);
    INSERT INTO sa_users VALUES
      ('u-a','teacher.a','must-not-be-selected'), ('u-b','teacher.b','secret-b'),
      ('u-manager','manager','secret-manager');
    INSERT INTO sa_documents VALUES
      ('doc-a','class-A','other.teacher','Class A'), ('doc-b','class-B','teacher.a','Own B doc'),
      ('doc-c','class-C','other.teacher','Class C');
    INSERT INTO sa_weekly_schedules VALUES
      ('week-a','class-A','other.teacher','[]'), ('week-b','class-B','teacher.a','[]'),
      ('week-c','class-C','other.teacher','[]');
    INSERT INTO sa_messages VALUES
      ('msg-sent','teacher.a','teacher.a','teacher.b','[]','[]','sent'),
      ('msg-to','teacher.b','teacher.b','teacher.a','[]','[]','to'),
      ('msg-recipient','teacher.b','teacher.b','teacher.c','["teacher.a"]','[]','recipient'),
      ('msg-class-a','other.teacher','other.teacher','other.staff','[]','["class-A"]','class A'),
      ('msg-class-b','other.teacher','other.teacher','other.staff','[]','["class-B"]','class B'),
      ('msg-private','teacher.c','teacher.c','teacher.d','[]','[]','private');
  `);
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
