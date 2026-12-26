import { parsePostgrestReadRequest } from "./postgrest-query.js";
import { json } from "./replication-ingest.js";

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

// Explicit per-resource authorization policy. Never infer teacher access merely
// because a newly added table happens to contain a class_id column.
const MANAGER_ONLY = new Set(["sa_finance"]);
const SELF_ONLY = new Set(["sa_users"]);
// sa_parent_contacts is deliberately not exposed by the standby API: the live
// primary Supabase project has no such relation, and the PWA explicitly keeps
// these records local when its Supabase upsert fails. Do not invent a D1-only
// server resource that would diverge from the primary source of truth.
const CLASS_ID_SCOPED = new Set([
  "sa_activities", "sa_attendance", "sa_class_homework",
  "sa_class_homework_feedback", "sa_discipline", "sa_evaluations",
  "sa_homework_feedback", "sa_homework_tasks",
  "sa_student_guidance", "sa_students",
]);
const STUDENT_RELATION_SCOPED = new Set(["sa_scores", "sa_competencies"]);
const TEACHER_OWNED_OR_CLASS_SCOPED = new Set(["sa_documents", "sa_weekly_schedules"]);
const MESSAGE_SCOPED = new Set(["sa_messages"]);

// Replication stores the authoritative mirror in school_rows.row_json.
// These fields were JSON/JSONB arrays in the PWA contract and must be restored
// to arrays/objects in the Supabase-compatible response.
const JSON_COLUMNS = Object.freeze({
  sa_users: ["class_ids"],
  sa_class_homework: ["items"],
  sa_messages: ["recipient_usernames", "class_ids", "class_labels", "read_by"],
  sa_weekly_schedules: ["slots"],
});
const BOOLEAN_COLUMNS = Object.freeze({
  sa_attendance: ["notice_approved"],
  sa_class_homework: ["active"],
  sa_homework_tasks: ["active"],
  sa_messages: ["share_enabled"],
});

function quote(identifier) {
  if (!IDENTIFIER.test(identifier)) throw new TypeError("invalid_sql_identifier");
  return '"' + identifier + '"';
}
function columnExpr(column, alias = "r") {
  if (!IDENTIFIER.test(column) || !["r", "s"].includes(alias)) throw new TypeError("invalid_sql_identifier");
  return "json_extract(" + alias + ".row_json, '$." + column + "')";
}

function classScopeClause(table, auth) {
  if (auth?.role === "manager") return { sql: "", params: [] };
  if (auth?.role !== "teacher") throw new TypeError("invalid_role");

  const scope = Array.isArray(auth.classScope)
    ? [...new Set(auth.classScope.filter(x => typeof x === "string" && x.length > 0 && x.length <= 128))]
    : [];
  const username = typeof auth.username === "string" ? auth.username : "";

  if (MANAGER_ONLY.has(table)) return { sql: "0=1", params: [] };
  if (SELF_ONLY.has(table)) {
    return username
      ? { sql: columnExpr("username") + " = ?", params: [username] }
      : { sql: "0=1", params: [] };
  }
  if (MESSAGE_SCOPED.has(table)) {
    const classClause = scope.length
      ? "EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(" + columnExpr("class_ids") +
        ") THEN " + columnExpr("class_ids") + " ELSE '[]' END) WHERE value IN (" +
        scope.map(() => "?").join(",") + "))"
      : "0=1";
    return {
      sql: "(" + columnExpr("sender_username") + " = ? OR " + columnExpr("from_user") + " = ? OR " +
        columnExpr("to_user") + " = ? OR EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(" +
        columnExpr("recipient_usernames") + ") THEN " + columnExpr("recipient_usernames") +
        " ELSE '[]' END) WHERE value = ?) OR " + classClause + ")",
      params: [username, username, username, username, ...scope],
    };
  }
  if (TEACHER_OWNED_OR_CLASS_SCOPED.has(table)) {
    const ownerColumn = table === "sa_documents" ? "teacher_username" : "owner";
    const ownClause = username ? columnExpr(ownerColumn) + " = ?" : "0=1";
    if (!scope.length) return { sql: ownClause, params: username ? [username] : [] };
    return {
      sql: "(" + columnExpr("class_id") + " IN (" + scope.map(() => "?").join(",") + ") OR " + ownClause + ")",
      params: username ? [...scope, username] : scope,
    };
  }
  if (!scope.length) return { sql: "0=1", params: [] };
  if (table === "sa_classes") {
    return { sql: columnExpr("id") + " IN (" + scope.map(() => "?").join(",") + ")", params: scope };
  }
  if (STUDENT_RELATION_SCOPED.has(table)) {
    return {
      sql: columnExpr("student_id") + " IN (SELECT " + columnExpr("id", "s") +
        " FROM school_rows s WHERE s.table_name='sa_students' AND s.is_deleted=0 AND " +
        columnExpr("class_id", "s") + " IN (" + scope.map(() => "?").join(",") + "))",
      params: scope,
    };
  }
  if (CLASS_ID_SCOPED.has(table)) {
    return { sql: columnExpr("class_id") + " IN (" + scope.map(() => "?").join(",") + ")", params: scope };
  }

  // Unknown/new resources must be explicitly classified before teacher access.
  return { sql: "0=1", params: [] };
}

export function getTeacherAuthorizationPolicy(table) {
  if (MANAGER_ONLY.has(table)) return "manager_only";
  if (SELF_ONLY.has(table)) return "self_only";
  if (MESSAGE_SCOPED.has(table)) return "message_participant_or_class";
  if (TEACHER_OWNED_OR_CLASS_SCOPED.has(table)) return "owner_or_class";
  if (STUDENT_RELATION_SCOPED.has(table)) return "student_class";
  if (CLASS_ID_SCOPED.has(table) || table === "sa_classes") return "class_scope";
  return "deny";
}

function filterSql(filter) {
  const column = columnExpr(filter.column);
  switch (filter.operator) {
    case "eq": return { sql: column + " = ?", params: [filter.value] };
    case "neq": return { sql: column + " != ?", params: [filter.value] };
    case "gt": return { sql: column + " > ?", params: [filter.value] };
    case "gte": return { sql: column + " >= ?", params: [filter.value] };
    case "lt": return { sql: column + " < ?", params: [filter.value] };
    case "lte": return { sql: column + " <= ?", params: [filter.value] };
    case "like": return { sql: column + " LIKE ?", params: [String(filter.value).replaceAll("*", "%").replaceAll("?", "_")] };
    case "ilike": return { sql: "LOWER(" + column + ") LIKE LOWER(?)", params: [String(filter.value).replaceAll("*", "%").replaceAll("?", "_")] };
    case "is":
      if (filter.value === "null") return { sql: column + " IS NULL", params: [] };
      return filter.value === "true"
        ? { sql: "(" + column + " = 'true' OR " + column + " = 1)", params: [] }
        : { sql: "(" + column + " = 'false' OR " + column + " = 0)", params: [] };
    case "in":
      return { sql: column + " IN (" + filter.value.map(() => "?").join(",") + ")", params: filter.value };
    default: throw new TypeError("unsupported_filter");
  }
}

export function buildPostgrestReadQuery(parsed, auth) {
  const scope = classScopeClause(parsed.table, auth);
  const filters = parsed.filters.map(filterSql);
  const where = ["r.table_name = ?", "r.is_deleted = 0"];
  const params = [parsed.table];
  if (scope.sql) { where.push("(" + scope.sql + ")"); params.push(...scope.params); }
  for (const filter of filters) { where.push("(" + filter.sql + ")"); params.push(...filter.params); }
  const select = parsed.columns.map(column =>
    columnExpr(column) + " AS " + quote(column)
  ).join(", ");
  const order = parsed.order.map(item =>
    columnExpr(item.column) + " " + item.direction.toUpperCase() + " " +
    item.nulls.replace("nulls", "NULLS ").toUpperCase()
  ).join(", ");
  const sql = "SELECT " + select + " FROM school_rows r WHERE " + where.join(" AND ") +
    (order ? " ORDER BY " + order : "") + " LIMIT ? OFFSET ?";
  params.push(parsed.limit, parsed.offset);
  return { sql, params };
}

export function normalizePostgrestRows(table, rows) {
  const jsonFields = JSON_COLUMNS[table] || [];
  const booleanFields = BOOLEAN_COLUMNS[table] || [];
  return rows.map(row => {
    const normalized = { ...row };
    for (const field of jsonFields) {
      if (typeof normalized[field] === "string") {
        try { normalized[field] = JSON.parse(normalized[field]); } catch { /* Preserve malformed source value for diagnosis. */ }
      }
    }
    for (const field of booleanFields) {
      if (normalized[field] === 0 || normalized[field] === 1) normalized[field] = normalized[field] === 1;
      else if (normalized[field] === "true" || normalized[field] === "false") normalized[field] = normalized[field] === "true";
    }
    return normalized;
  });
}

export async function handlePostgrestRead(request, env, auth, origin = "") {
  if (request.method !== "GET") return json({ ok: false, error: "read_only_api_stage" }, 501, origin);
  let parsed;
  try {
    parsed = parsePostgrestReadRequest(new URL(request.url));
  } catch (error) {
    return json({ ok: false, error: error?.message || "invalid_query" }, 400, origin);
  }

  const state = await env.DB.prepare(
    "SELECT authority_mode,baseline_complete FROM school_migration_state WHERE id=1"
  ).first();
  if (!state || state.authority_mode !== "backup_active" || Number(state.baseline_complete) !== 1) {
    return json({ ok: false, error: "standby_api_not_promoted_or_baseline_incomplete" }, 503, origin);
  }
  const registry = await env.DB.prepare(
    "SELECT enabled FROM school_api_schema_registry WHERE table_name=?"
  ).bind(parsed.table).first();
  if (!registry || Number(registry.enabled) !== 1) {
    return json({ ok: false, error: "api_resource_disabled" }, 503, origin);
  }

  let offset = parsed.offset;
  let limit = parsed.limit;
  const range = request.headers.get("Range");
  if (range) {
    const parts = range.trim().split("-");
    const validParts = parts.length === 2 && parts.every(part =>
      part.length > 0 && [...part].every(char => char >= "0" && char <= "9"));
    if (!validParts) return json({ ok: false, error: "invalid_range" }, 400, origin);
    const start = Number(parts[0]), end = Number(parts[1]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start || end - start + 1 > 500) {
      return json({ ok: false, error: "invalid_range" }, 400, origin);
    }
    offset = start;
    limit = end - start + 1;
  }
  const query = buildPostgrestReadQuery({ ...parsed, offset, limit }, auth);
  const result = await env.DB.prepare(query.sql).bind(...query.params).all();
  const rows = normalizePostgrestRows(parsed.table, result?.results || []);
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Range": offset + "-" + (offset + Math.max(rows.length - 1, 0)) + "/*",
    "Accept-Ranges": "items",
    "Vary": "Origin",
  });
  if (origin === "https://reza-2202.github.io") headers.set("Access-Control-Allow-Origin", origin);
  return new Response(JSON.stringify(rows), { status: 200, headers });
}
