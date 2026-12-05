import test from "node:test";
import assert from "node:assert/strict";
import { prepareSourceCompatibleRow, SOURCE_CRUD_TABLES } from "../src/postgrest-source-validation.js";

test("source codec enables only the reviewed CRUD subset", () => {
  assert.deepEqual(SOURCE_CRUD_TABLES, [
    "sa_classes", "sa_students", "sa_activities", "sa_attendance", "sa_class_homework",
    "sa_class_homework_feedback", "sa_competencies", "sa_finance", "sa_discipline", "sa_evaluations",
    "sa_homework_tasks", "sa_homework_feedback", "sa_scores", "sa_weekly_schedules"
  ]);
});

test("attendance applies source defaults and enforces not-null and primitive types", () => {
  const valid = prepareSourceCompatibleRow("sa_attendance", {
    id: "a1", student_id: "s1", class_id: "c1", date: "2026-12-03", status: "present"
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.row.notice_approved, false);
  assert.equal(typeof valid.row.created_at, "string");
  assert.equal(prepareSourceCompatibleRow("sa_attendance", {
    id: "a1", student_id: "s1", class_id: "c1", date: "2026-12-03", status: 1
  }).error, "source_type_violation:status");
  assert.equal(prepareSourceCompatibleRow("sa_attendance", {
    id: "a1", class_id: "c1", date: "2026-12-03", status: "present"
  }).error, "source_not_null_violation:student_id");
});

test("class homework enforces UUID, JSON array, date and boolean source types", () => {
  const row = {
    id: "0a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233", class_id: "c1", due_date: "2026-12-04",
    items: [{ text: "تمرین" }]
  };
  const valid = prepareSourceCompatibleRow("sa_class_homework", row);
  assert.equal(valid.ok, true);
  assert.equal(valid.row.active, true);
  assert.equal(valid.row.title, "تکالیف امروز کلاس");
  assert.equal(prepareSourceCompatibleRow("sa_class_homework", { ...row, items: {} }).error,
    "source_type_violation:items");
  assert.equal(prepareSourceCompatibleRow("sa_class_homework", { ...row, due_date: "1405/09/13" }).error,
    "source_type_violation:due_date");
  assert.equal(prepareSourceCompatibleRow("sa_class_homework", { ...row, id: "not-a-uuid" }).error,
    "source_type_violation:id");
});

test("updates validate the merged row and preserve unchanged source fields", () => {
  const existing = {
    id: "score-1", student_id: "student-1", subject: "ریاضی", score: 18, level: "خوب"
  };
  const updated = prepareSourceCompatibleRow("sa_scores", { score: 19 }, existing);
  assert.equal(updated.ok, true);
  assert.equal(updated.row.subject, "ریاضی");
  assert.equal(updated.row.score, 19);
  assert.equal(prepareSourceCompatibleRow("sa_scores", { score: "19" }, existing).error,
    "source_type_violation:score");
});

test("unknown tables are denied instead of receiving generic JSON writes", () => {
  assert.deepEqual(prepareSourceCompatibleRow("sa_messages", { id: "m1" }), {
    ok: false, error: "source_crud_schema_not_enabled"
  });
});


test("homework feedback enforces source status CHECKs and UUID task references", () => {
  const valid = prepareSourceCompatibleRow("sa_class_homework_feedback", {
    id: "0a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233",
    task_id: "1a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233",
    class_id: "class-1", student_id: "student-1", status: "done"
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.row.comment, "");
  assert.equal(prepareSourceCompatibleRow("sa_class_homework_feedback", {
    id: "0a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233",
    task_id: "1a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233",
    class_id: "class-1", student_id: "student-1", status: "finished"
  }).error, "source_check_violation:status");
});


test("class and student master rows match source required columns and types", () => {
  const cls = prepareSourceCompatibleRow("sa_classes", {
    id: "class-1", label: "اول الف", grade: "1", section: "الف"
  });
  assert.equal(cls.ok, true);
  assert.equal(prepareSourceCompatibleRow("sa_classes", {
    id: "class-1", label: "اول الف", grade: "1"
  }).error, "source_not_null_violation:section");
  const student = prepareSourceCompatibleRow("sa_students", {
    id: "student-1", first_name: "علی", last_name: "رضایی", code: "STU-001", class_id: "class-1"
  });
  assert.equal(student.ok, true);
  assert.equal(typeof student.row.created_at, "string");
  assert.equal(prepareSourceCompatibleRow("sa_students", {
    id: "student-1", first_name: "علی", last_name: "رضایی"
  }).error, "source_not_null_violation:code");
});


test("finance amount is a positive safe integer and status defaults to pending", () => {
  const valid = prepareSourceCompatibleRow("sa_finance", {
    id: "finance-1", student_id: "student-1", class_id: "class-1",
    date: "2026-12-03", amount: 125000, topic: "شهریه"
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.row.status, "pending");
  assert.equal(prepareSourceCompatibleRow("sa_finance", {
    id: "finance-2", student_id: "student-1", class_id: "class-1",
    date: "2026-12-03", amount: 0, topic: "شهریه"
  }).error, "source_check_violation:amount");
  assert.equal(prepareSourceCompatibleRow("sa_finance", {
    id: "finance-3", student_id: "student-1", class_id: "class-1",
    date: "2026-12-03", amount: "125000", topic: "شهریه"
  }).error, "source_type_violation:amount");
});


test("classwide homework tasks validate UUIDs, due dates, activity flags and defaults", () => {
  const valid = prepareSourceCompatibleRow("sa_homework_tasks", {
    id: "0a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233",
    guidance_id: "classwide-task-1-student-1", student_id: "student-1",
    class_id: "class-1", source_type: "classwide", source_id: "task-1",
    homework: "تمرین ریاضی", due_date: "2026-12-04"
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.row.active, true);
  assert.equal(valid.row.guidance, "");
  assert.equal(prepareSourceCompatibleRow("sa_homework_tasks", {
    id: "bad", guidance_id: "g1", student_id: "s1", class_id: "c1",
    homework: "task", due_date: "2026-12-04"
  }).error, "source_type_violation:id");
});
