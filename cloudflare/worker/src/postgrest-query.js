// Safe, side-effect-free parser for the subset of PostgREST query syntax observed in the school PWA.
// Deliberately not wired to HTTP routes until per-table schema and role policies are complete.
const TABLES = new Set(["sa_achievements","sa_parent_portal_packages","sa_teacher_parent_link_permission","sa_activities","sa_attendance","sa_class_homework","sa_class_homework_feedback","sa_classes","sa_competencies","sa_discipline","sa_documents","sa_evaluations","sa_finance","sa_homework_feedback","sa_homework_tasks","sa_messages","sa_parent_contacts","sa_scores","sa_student_guidance","sa_students","sa_users","sa_weekly_schedules"]);
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const FILTER_OPERATORS = new Set(["eq","neq","gt","gte","lt","lte","like","ilike","is","in"]);
function invalid(reason) { const error = new TypeError(reason); error.code = "invalid_postgrest_query"; throw error; }
function decodeValue(value) { try { return decodeURIComponent(value.split("+").join("%20")); } catch { return invalid("malformed_query_encoding"); } }
function parseFilter(raw) {
  const dot = raw.indexOf("."); if (dot <= 0) return invalid("filter_operator_required");
  const column = raw.slice(0,dot), expression = raw.slice(dot+1);
  if (!IDENTIFIER.test(column)) return invalid("invalid_filter_column");
  const split = expression.indexOf("."); if (split <= 0) return invalid("filter_operator_required");
  const operator = expression.slice(0,split).toLowerCase(), rawValue = expression.slice(split+1);
  if (!FILTER_OPERATORS.has(operator) || !rawValue) return invalid("unsupported_filter");
  if (operator === "in") {
    if (!rawValue.startsWith("(") || !rawValue.endsWith(")")) return invalid("invalid_in_filter");
    const inner = rawValue.slice(1,-1); if (!inner || inner.length > 2000) return invalid("invalid_in_filter");
    const values = inner.split(",").map(value => value.trim());
    if (values.some(value => !value || /[()]/.test(value))) return invalid("invalid_in_filter");
    return { column, operator, value: values };
  }
  if ([...rawValue].some(char => char.charCodeAt(0) < 32) || rawValue.length > 2000) return invalid("invalid_filter_value");
  if (operator === "is" && !["null","true","false"].includes(rawValue.toLowerCase())) return invalid("invalid_is_filter");
  return { column, operator, value: decodeValue(rawValue) };
}
function parseOrder(raw) {
  if (raw.length > 1000) return invalid("order_too_long");
  return raw.split(",").map(item => {
    const parts = item.trim().split(".");
    if (parts.length > 3 || !IDENTIFIER.test(parts[0])) return invalid("invalid_order");
    const direction = (parts[1] || "asc").toLowerCase(), nulls = (parts[2] || "nullslast").toLowerCase();
    if (!["asc","desc"].includes(direction) || !["nullsfirst","nullslast"].includes(nulls)) return invalid("invalid_order");
    return { column: parts[0], direction, nulls };
  });
}
export function parsePostgrestReadRequest(urlLike, { maxLimit = 500 } = {}) {
  const url = urlLike instanceof URL ? urlLike : new URL(String(urlLike), "https://worker.invalid");
  const segments = url.pathname.split("/");
  const table = segments.length === 4 && segments[1] === "rest" && segments[2] === "v1" ? segments[3] : "";
  if (!/^[a-z][a-z0-9_]*$/.test(table) || !TABLES.has(table)) return invalid("table_not_allowlisted");
  const params = url.searchParams, select = params.get("select") || "*";
  if (select.length > 2000) return invalid("select_too_long");
  const columns = select.split(",").map(value => value.trim());
  if (!columns.length || columns.some(value => value !== "*" && !IDENTIFIER.test(value))) return invalid("unsupported_select_expression");
  const filters = [];
  for (const [key,value] of params.entries()) { if (["select","order","limit","offset"].includes(key)) continue; if (!IDENTIFIER.test(key)) return invalid("invalid_filter_column"); filters.push(parseFilter(key+"."+value)); }
  const limitRaw = params.get("limit"), offsetRaw = params.get("offset");
  const limit = limitRaw === null ? Math.min(100,maxLimit) : Number(limitRaw), offset = offsetRaw === null ? 0 : Number(offsetRaw);
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > maxLimit || !Number.isSafeInteger(offset) || offset < 0) return invalid("invalid_pagination");
  const order = params.has("order") ? parseOrder(params.get("order")) : [];
  return Object.freeze({ table, columns:Object.freeze(columns), filters:Object.freeze(filters), order:Object.freeze(order), limit, offset });
}
export const POSTGREST_READ_TABLES = Object.freeze([...TABLES]);
