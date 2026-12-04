// Server-side authorization contract used by the standby PostgREST mutation
// handler. Authorization is derived from the authenticated Worker session actor;
// it must never be replaced with browser-supplied role or username credentials.
import { PWA_API_SCHEMA } from "./live-api-schema.js";

// These resources require source-side RPC, trigger, storage, or manager workflow
// parity that the generic JSON-row writer does not implement. Deny them BEFORE
// the manager fast path as well as for teachers.
const BLOCKED = new Set([
  "sa_users", "sa_parent_contacts", "sa_messages",
  "sa_documents", "sa_student_guidance",
  "sa_achievements",
]);
const MANAGER_ONLY = new Set(["sa_classes", "sa_students"]);
const CLASS_SCOPED = new Set([
  "sa_activities", "sa_attendance", "sa_class_homework", "sa_homework_tasks", "sa_finance",
  "sa_class_homework_feedback", "sa_discipline", "sa_evaluations",
  "sa_homework_feedback", "sa_student_guidance",
  "sa_documents", "sa_weekly_schedules",
]);
const STUDENT_SCOPED = new Set(["sa_scores", "sa_competencies"]);
const SENSITIVE = /password|token|secret|authorization|credential|service[_-]?role|api[_-]?key/i;

function deny(reason, status = 403) { return { ok: false, status, error: reason }; }
function validActor(actor) {
  return actor && typeof actor.userId === "string" && actor.userId.length > 0 &&
    ["manager", "teacher"].includes(actor.role);
}
function parseRow(row) {
  if (!row || Number(row.is_deleted) === 1 || typeof row.row_json !== "string") return null;
  try {
    const value = JSON.parse(row.row_json);
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch { return null; }
}
function inScope(actor, classId) {
  return typeof classId === "string" && classId.length > 0 &&
    Array.isArray(actor.classScope) && actor.classScope.includes(classId);
}
async function loadRow(DB, table, rowId) {
  if (typeof rowId !== "string" || !rowId) return null;
  const row = await DB.prepare(
    "SELECT row_id,row_json,is_deleted FROM school_rows WHERE table_name=? AND row_id=?"
  ).bind(table, rowId).first();
  return parseRow(row);
}
async function loadStudent(DB, studentId) {
  if (typeof studentId !== "string" || !studentId) return null;
  const row = await DB.prepare(
    "SELECT row_json,is_deleted FROM school_rows WHERE table_name='sa_students' AND row_id=?"
  ).bind(studentId).first();
  return parseRow(row);
}
async function loadClass(DB, classId) {
  if (typeof classId !== "string" || !classId) return null;
  const row = await DB.prepare(
    "SELECT row_json,is_deleted FROM school_rows WHERE table_name='sa_classes' AND row_id=?"
  ).bind(classId).first();
  return parseRow(row);
}
async function resolveExisting(DB, table, rowId, payload) {
  if (rowId) return loadRow(DB, table, rowId);
  // Match only the two exact alternate conflict targets implemented by the write store.
  if (table === "sa_homework_tasks" && payload?.guidance_id) {
    const row = await DB.prepare(`
      SELECT row_id,row_json,is_deleted FROM school_rows
      WHERE table_name=? AND is_deleted=0 AND json_extract(row_json,'$.guidance_id')=?
      LIMIT 1
    `).bind(table, String(payload.guidance_id)).first();
    return parseRow(row);
  }
  if (table === "sa_weekly_schedules" && payload?.class_id && payload?.owner) {
    const row = await DB.prepare(`
      SELECT row_id,row_json,is_deleted FROM school_rows
      WHERE table_name=? AND is_deleted=0 AND json_extract(row_json,'$.class_id')=?
        AND json_extract(row_json,'$.owner')=? LIMIT 1
    `).bind(table, String(payload.class_id), String(payload.owner)).first();
    return parseRow(row);
  }
  return null;
}

export async function authorizeBackupMutation({
  DB, table, rowId = null, operation, payload = null, actor,
}) {
  if (!DB || typeof DB.prepare !== "function") return deny("authorization_database_unavailable", 503);
  if (!validActor(actor)) return deny("authenticated_actor_required", 401);
  if (!PWA_API_SCHEMA[table] || BLOCKED.has(table)) return deny("write_resource_blocked");
  if (!["insert", "upsert", "update", "delete"].includes(operation)) return deny("unsupported_mutation", 400);
  if (table === "sa_students" && operation === "delete") return deny("student_delete_requires_award_certificate_edge_function_parity", 501);
  if (MANAGER_ONLY.has(table) && actor.role !== "manager") return deny("manager_role_required");
  if (table === "sa_finance" && operation !== "insert" && actor.role !== "manager") {
    return deny("finance_update_delete_manager_only");
  }
  if (actor.role !== "manager" && !CLASS_SCOPED.has(table) && !STUDENT_SCOPED.has(table)) return deny("teacher_write_policy_unavailable");

  const existing = ["update", "delete"].includes(operation) || operation === "upsert"
    ? await resolveExisting(DB, table, rowId, payload) : null;
  if (["update", "delete"].includes(operation) && !existing) return deny("row_not_found", 404);
  const proposed = operation === "delete" ? existing :
    (operation === "update" || (operation === "upsert" && existing))
      ? { ...existing, ...(payload || {}) } : payload;
  if (!proposed || typeof proposed !== "object" || Array.isArray(proposed)) return deny("row_payload_required", 400);
  if (Object.keys(proposed).some(key => SENSITIVE.test(key))) return deny("sensitive_column_forbidden");

  let referencedClassId = proposed.class_id;
  if (proposed.student_id !== undefined && proposed.student_id !== null && proposed.student_id !== "") {
    const student = await loadStudent(DB, String(proposed.student_id));
    if (!student || typeof student.class_id !== "string" || !student.class_id) {
      return deny("student_not_found_or_unassigned", 409);
    }
    if (referencedClassId !== undefined && referencedClassId !== null &&
        String(referencedClassId) !== student.class_id) return deny("student_class_mismatch", 409);
    referencedClassId = student.class_id;
  }
  if (referencedClassId !== undefined && referencedClassId !== null && referencedClassId !== "") {
    if (!await loadClass(DB, String(referencedClassId))) return deny("class_not_found", 409);
  }
  const incomingKeys = payload && typeof payload === "object" ? Object.keys(payload) : [];
  if (table === "sa_students" && incomingKeys.includes("photo_path") &&
      String(payload.photo_path || "") !== String(existing?.photo_path || "")) {
    return deny("student_photo_storage_not_enabled", 501);
  }
  if (table === "sa_homework_tasks") {
    if (operation === "delete") return deny("homework_task_delete_requires_archive_workflow", 501);
    if (operation === "update" && existing && existing.source_type !== "classwide") {
      const completionFields = new Set(["active","completed_at","completed_by","completed_role","updated_at"]);
      if (incomingKeys.some(key => !completionFields.has(key))) {
        return deny("homework_task_guidance_trigger_parity_required", 501);
      }
    } else {
      if (proposed.source_type !== "classwide" || !proposed.source_id || !proposed.student_id) {
        return deny("homework_task_guidance_trigger_parity_required", 501);
      }
      const expectedGuidanceId = "classwide-" + String(proposed.source_id) + "-" + String(proposed.student_id);
      if (proposed.guidance_id !== expectedGuidanceId) return deny("homework_task_guidance_id_mismatch", 409);
    }
  }
  if (actor.role === "manager") return { ok: true, policy: "manager_with_reference_checks" };

  // Existing-row mutations must be authorized against the row's CURRENT
  // ownership/class before considering the proposed payload. Otherwise a
  // teacher could move an out-of-scope row into their own class and take it over.
  if (existing) {
    if (table === "sa_weekly_schedules" && existing.owner !== actor.username) {
      return deny("schedule_owner_mismatch");
    }
    let existingClassId = existing.class_id;
    if ((!existingClassId || typeof existingClassId !== "string") && existing.student_id) {
      const currentStudent = await loadStudent(DB, String(existing.student_id));
      existingClassId = currentStudent?.class_id;
    }
    if (!inScope(actor, existingClassId)) return deny("class_scope_denied");
    if (existing.class_id && proposed.class_id !== undefined &&
        String(proposed.class_id) !== String(existing.class_id)) {
      return deny("class_scope_reassignment_forbidden");
    }
    if (existing.student_id && proposed.student_id !== undefined &&
        String(proposed.student_id) !== String(existing.student_id)) {
      return deny("student_reassignment_forbidden");
    }
  }

  if (table === "sa_homework_tasks" && proposed.assigned_role !== undefined &&
      proposed.assigned_role !== "teacher") return deny("homework_task_assigned_role_mismatch");
  if (table === "sa_homework_tasks" && proposed.completed_role !== undefined &&
      proposed.completed_role !== null && proposed.completed_role !== "" &&
      proposed.completed_role !== "teacher") return deny("homework_task_completed_role_mismatch");
  if (table === "sa_finance" && actor.role === "teacher") {
    if (proposed.status !== undefined && proposed.status !== "pending") {
      return deny("finance_teacher_insert_must_be_pending");
    }
    if (proposed.created_role !== undefined && proposed.created_role !== "teacher") {
      return deny("finance_created_role_must_be_teacher");
    }
    for (const field of ["approved_by","approved_at","approval_text"]) {
      if (proposed[field] !== undefined && proposed[field] !== null && proposed[field] !== "") {
        return deny("finance_approval_fields_manager_only");
      }
    }
  }

  const managerApprovalFields = table === "sa_attendance"
    ? ["notice_approved","notice_approved_by","notice_approved_at"]
    : table === "sa_discipline" ? ["approved_by","approved_at","decision_text"] : [];
  if (incomingKeys.some(key => managerApprovalFields.includes(key))) {
    return deny("manager_approval_fields_forbidden_for_teacher");
  }
  if (table === "sa_discipline" && incomingKeys.includes("status") && payload.status !== "pending") {
    return deny("teacher_discipline_status_must_remain_pending");
  }
  if (["update","delete"].includes(operation) && table === "sa_discipline" &&
      existing && existing.status && existing.status !== "pending") {
    return deny("manager_reviewed_discipline_record_locked");
  }
  for (const field of ["recorded_by","created_by","assigned_by","teacher_name","completed_by"]) {
    if (incomingKeys.includes(field) && payload[field] !== null && payload[field] !== undefined &&
        String(payload[field]).trim() !== actor.username &&
        String(payload[field]).trim() !== actor.displayName) {
      return deny("teacher_identity_mismatch");
    }
  }

  if (table === "sa_documents") {
    if (proposed.teacher_username !== actor.username) return deny("document_owner_mismatch");
    if (!inScope(actor, proposed.class_id)) return deny("class_scope_denied");
    return { ok: true, policy: "teacher_owned_document" };
  }
  if (table === "sa_weekly_schedules") {
    if (proposed.owner !== actor.username) return deny("schedule_owner_mismatch");
    if (!inScope(actor, proposed.class_id)) return deny("class_scope_denied");
    return { ok: true, policy: "teacher_owned_schedule" };
  }

  let classId = proposed.class_id;
  if (proposed.student_id !== undefined && proposed.student_id !== null && proposed.student_id !== "") {
    const student = await loadStudent(DB, String(proposed.student_id));
    if (!student || typeof student.class_id !== "string" || !student.class_id) {
      return deny("student_not_found_or_unassigned", 409);
    }
    if (classId !== undefined && classId !== null && String(classId) !== student.class_id) {
      return deny("student_class_mismatch", 409);
    }
    classId = student.class_id;
  }
  if (STUDENT_SCOPED.has(table) && !proposed.student_id) return deny("student_id_required", 400);
  if (!inScope(actor, classId)) return deny("class_scope_denied");

  // If a row has an explicit username ownership field, it must belong to this session.
  for (const field of ["assigned_username", "teacher_username"]) {
    if (proposed[field] !== undefined && proposed[field] !== null &&
        String(proposed[field]).trim() !== actor.username) {
      return deny("teacher_identity_mismatch");
    }
  }
  if (proposed.created_role !== undefined && proposed.created_role !== "teacher") {
    return deny("teacher_role_spoofing_denied");
  }
  return { ok: true, policy: STUDENT_SCOPED.has(table) ? "student_class_scope" : "class_scope" };
}
