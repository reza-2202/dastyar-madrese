// Safe, side-effect-free parser for direct PWA table resources.
// The authenticated HTTP read/write handlers call this parser; route-level
// readiness, resource registry, and per-table authorization gates remain separate.
import { PWA_API_SCHEMA, BLOCKED_PWA_TABLES } from "./live-api-schema.js";
const TABLES = new Set(Object.keys(PWA_API_SCHEMA));
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const FILTER_OPERATORS = new Set(["eq","neq","gt","gte","lt","lte","like","ilike","is","in"]);
function invalid(reason) { const error = new TypeError(reason); error.code = "invalid_postgrest_query"; throw error; }
// URLSearchParams has already decoded query values. Decoding a second time
// corrupts literal PostgREST wildcards such as %term% and can reject valid UTF-8.
function decodeValue(value) {
  if ([...value].some(char => char.charCodeAt(0) < 32)) return invalid("invalid_filter_value");
  return value;
}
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
export function parsePostgrestReadRequest(urlLike, { maxLimit = 500, allowMutationParams = false } = {}) {
  const url = urlLike instanceof URL ? urlLike : new URL(String(urlLike), "https://worker.invalid");
  const segments = url.pathname.split("/");
  const table = segments.length === 4 && segments[1] === "rest" && segments[2] === "v1" ? segments[3] : "";
  if (!/^[a-z][a-z0-9_]*$/.test(table) || !TABLES.has(table)) {
    if (BLOCKED_PWA_TABLES[table]) return invalid("table_unavailable_" + table);
    return invalid("table_not_allowlisted");
  }
  const schema = PWA_API_SCHEMA[table];
  const params = url.searchParams, select = params.get("select") || "*";
  if (select.length > 2000) return invalid("select_too_long");
  const requestedColumns = select.split(",").map(value => value.trim());
  if (!requestedColumns.length || requestedColumns.some(value => value !== "*" && !IDENTIFIER.test(value))) return invalid("unsupported_select_expression");
  const columns = requestedColumns.includes("*") ? [...schema.columns] : requestedColumns;
  if (new Set(columns).size !== columns.length || columns.some(value => !schema.columns.includes(value))) return invalid("unknown_or_forbidden_column");
  const filters = [];
  for (const [key,value] of params.entries()) {
    if (["select","order","limit","offset"].includes(key) || (allowMutationParams && key === "on_conflict")) continue;
    if (!schema.columns.includes(key)) return invalid("unknown_or_forbidden_filter_column");
    if (!IDENTIFIER.test(key)) return invalid("invalid_filter_column");
    filters.push(parseFilter(key+"."+value));
  }
  const limitRaw = params.get("limit"), offsetRaw = params.get("offset");
  const limit = limitRaw === null ? Math.min(100,maxLimit) : Number(limitRaw), offset = offsetRaw === null ? 0 : Number(offsetRaw);
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > maxLimit || !Number.isSafeInteger(offset) || offset < 0) return invalid("invalid_pagination");
  const order = params.has("order") ? parseOrder(params.get("order")) : [];
  if (order.some(item => !schema.columns.includes(item.column))) return invalid("unknown_or_forbidden_order_column");
  return Object.freeze({ table, columns:Object.freeze(columns), filters:Object.freeze(filters), order:Object.freeze(order), limit, offset });
}
export const POSTGREST_READ_TABLES = Object.freeze([...TABLES]);
