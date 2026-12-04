import {
  parseAssignedClassIds,
  validateTeacherClassAssignments,
} from "./class-assignment-audit.ts";

const classes = [
  { id: "c1الف", teacher_user: "teacher.one", teacher_name: "معلم اول" },
  { id: "c2ب", teacher_user: "teacher.two", teacher_name: "معلم دوم" },
];

Deno.test("accepts PWA username-to-teacher_user assignment", () => {
  validateTeacherClassAssignments(
    [{ id: "u1", username: "teacher.one", full_name: "نام اول", role: "teacher", class_ids: ["c1الف"] }],
    classes,
  );
});

Deno.test("accepts PWA full_name-to-teacher_name assignment", () => {
  validateTeacherClassAssignments(
    [{ id: "u1", username: "معلم اول", full_name: "معلم اول", role: "teacher", class_ids: '["c1الف"]' }],
    classes,
  );
});

Deno.test("accepts multiple explicitly assigned classes when identity matches", () => {
  validateTeacherClassAssignments(
    [{ id: "u2", username: "teacher.two", full_name: "نام دوم", role: "teacher", class_ids: ["c2ب"] }],
    classes,
  );
});

Deno.test("rejects class IDs absent from authoritative sa_classes", () => {
  let thrown = false;
  try {
    validateTeacherClassAssignments(
      [{ id: "u1", username: "teacher.one", full_name: "نام اول", role: "teacher", class_ids: ["unknown"] }],
      classes,
    );
  } catch (error) { thrown = error instanceof Error && error.message === "teacher_class_assignment_missing_class"; }
  if (!thrown) throw new Error("expected missing class to be rejected");
});

Deno.test("rejects class assigned to a different teacher identity", () => {
  let thrown = false;
  try {
    validateTeacherClassAssignments(
      [{ id: "u1", username: "teacher.one", full_name: "نام اول", role: "teacher", class_ids: ["c2ب"] }],
      classes,
    );
  } catch (error) { thrown = error instanceof Error && error.message === "teacher_class_assignment_identity_mismatch"; }
  if (!thrown) throw new Error("expected cross-teacher class assignment to be rejected");
});

Deno.test("rejects duplicate and malformed class IDs", () => {
  for (const value of [["c1الف", "c1الف"], "not-json", [""]]) {
    let thrown = false;
    try { parseAssignedClassIds(value); } catch { thrown = true; }
    if (!thrown) throw new Error("expected invalid class scope to be rejected");
  }
});

Deno.test("does not apply teacher assignment checks to manager accounts", () => {
  validateTeacherClassAssignments(
    [{ id: "admin", username: "admin", role: "manager", class_ids: [] }],
    [],
  );
});
