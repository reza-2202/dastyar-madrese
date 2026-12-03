// Source-derived row codec for the deliberately supported CRUD subset.
// Captured from the read-only Supabase catalog manifest (2026-12-03).
// Unknown resources/columns remain denied by the mutation contract.
const SCHEMA = Object.freeze({
  sa_activities: {
    required: ["id","student_id","class_id"],
    text: ["id","student_id","class_id","type","subject","weekday","date","level","notes","recorded_by","teacher_group"],
    number: ["score"], timestamp: ["created_at"]
  },
  sa_attendance: {
    required: ["id","student_id","class_id","date","status"],
    text: ["id","student_id","class_id","date","status","recorded_by","weekday","notice_approved_by"],
    boolean: ["notice_approved"], timestamp: ["created_at","notice_approved_at"],
    defaults: { notice_approved: false, created_at: () => new Date().toISOString() }
  },
  sa_class_homework: {
    required: ["id","class_id","class_name","title","items","assigned_by","assigned_username","assigned_at","due_date","active","created_at","updated_at"],
    uuid: ["id"], text: ["class_id","class_name","title","assigned_by","assigned_username"],
    jsonArray: ["items"], boolean: ["active"], date: ["due_date"],
    timestamp: ["assigned_at","created_at","updated_at"],
    defaults: {
      class_name: "", title: "تکالیف امروز کلاس", items: [],
      assigned_by: "", assigned_username: "", assigned_at: () => new Date().toISOString(),
      active: true, created_at: () => new Date().toISOString(), updated_at: () => new Date().toISOString()
    }
  },
  sa_competencies: {
    required: ["id","student_id","name"],
    text: ["id","student_id","name","level"]
  },
  sa_discipline: {
    required: ["id","student_id","class_id","date","details","status","created_at"],
    text: ["id","student_id","class_id","date","weekday","details","created_by","created_role","status","approved_by","decision_text","category","feedback","invite_date","invite_time"],
    timestamp: ["approved_at","created_at"],
    defaults: { status: "pending", created_at: () => new Date().toISOString() }
  },
  sa_evaluations: {
    required: ["id","student_id","class_id"],
    text: ["id","student_id","class_id","month","subject","weekday","date","level","notes","recorded_by"],
    number: ["score"], timestamp: ["created_at"],
    defaults: { created_at: () => new Date().toISOString() }
  },
  sa_scores: {
    required: ["id","student_id","subject"],
    text: ["id","student_id","subject","level"],
    number: ["score"], timestamp: ["updated_at"],
    defaults: { updated_at: () => new Date().toISOString() }
  },
  sa_weekly_schedules: {
    required: ["id","class_id","owner","slots"],
    text: ["id","class_id","owner","owner_name","updated_at"],
    jsonObject: ["slots"], timestamp: ["created_at"],
    defaults: { slots: {}, created_at: () => new Date().toISOString() }
  }
});

const TYPES = ["text","number","boolean","timestamp","date","uuid","jsonArray","jsonObject"];

function validDate(value) {
  if (typeof value !== "string" || !/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const [y,m,d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y,m-1,d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m-1 && date.getUTCDate() === d;
}
function validTimestamp(value) {
  return typeof value === "string" && value.length <= 64 && Number.isFinite(Date.parse(value));
}
function validUuid(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function prepareSourceCompatibleRow(table, payload, existing = null) {
  const schema = SCHEMA[table];
  if (!schema) return { ok: false, error: "source_crud_schema_not_enabled" };
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return { ok: false, error: "row_payload_required" };
  const row = { ...(existing || {}) };
  for (const [key,value] of Object.entries(payload)) row[key] = value;
  for (const [key,value] of Object.entries(schema.defaults || {})) {
    if (row[key] === undefined) row[key] = typeof value === "function" ? value() : structuredClone(value);
  }
  for (const key of schema.required) {
    if (row[key] === undefined || row[key] === null) return { ok: false, error: "source_not_null_violation:" + key };
  }
  for (const type of TYPES) {
    for (const key of schema[type] || []) {
      if (row[key] === undefined || row[key] === null) continue;
      const value = row[key];
      let valid = true;
      if (type === "text") valid = typeof value === "string";
      else if (type === "number") valid = typeof value === "number" && Number.isFinite(value);
      else if (type === "boolean") valid = typeof value === "boolean";
      else if (type === "timestamp") valid = validTimestamp(value);
      else if (type === "date") valid = validDate(value);
      else if (type === "uuid") valid = validUuid(value);
      else if (type === "jsonArray") valid = Array.isArray(value);
      else if (type === "jsonObject") valid = !!value && typeof value === "object" && !Array.isArray(value);
      if (!valid) return { ok: false, error: "source_type_violation:" + key };
    }
  }
  return { ok: true, row };
}

export const SOURCE_CRUD_TABLES = Object.freeze(Object.keys(SCHEMA));
