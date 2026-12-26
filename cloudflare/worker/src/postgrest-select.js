// Read-only SQL planner for the D1 JSON-row mirror.
// This module is deliberately not wired to HTTP routes: every registry entry remains disabled
// until its PostgreSQL schema and role policy have been independently verified.
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const OPS = new Set(["eq","neq","gt","gte","lt","lte","like","ilike","is","in"]);
function fail(code) { const error = new TypeError(code); error.code = code; throw error; }
function jsonPath(column) {
  if (!IDENTIFIER.test(column)) fail("invalid_column");
  return '$."' + column + '"';
}
function normalizeFilter(filter) {
  if (!filter || typeof filter !== "object") fail("invalid_filter");
  if (!IDENTIFIER.test(filter.column)) fail("invalid_column");
  if (!OPS.has(filter.operator)) fail("unsupported_filter");
  if (filter.operator === "in") {
    if (!Array.isArray(filter.value) || !filter.value.length || filter.value.length > 100) fail("invalid_in_filter");
    return filter.value;
  }
  if (filter.operator === "is" && !["null","true","false"].includes(String(filter.value).toLowerCase())) fail("invalid_is_filter");
  if (typeof filter.value === "string" && filter.value.length > 2000) fail("filter_value_too_long");
  return [filter.value];
}
export function buildPostgrestSelect(query) {
  if (!query || !/^[a-z][a-z0-9_]*$/.test(query.table)) fail("invalid_table");
  if (!Array.isArray(query.columns) || !query.columns.length ||
      query.columns.some(column => column !== "*" && !IDENTIFIER.test(column))) fail("invalid_projection");
  if (!Array.isArray(query.filters) || !Array.isArray(query.order)) fail("invalid_query_shape");
  const where = [
    "table_name = ?",
    "is_deleted = 0",
    "EXISTS (SELECT 1 FROM school_api_schema_registry r WHERE r.table_name = ? AND r.enabled = 1 AND r.storage_mode = 'json_document')"
  ];
  const bindings = [query.table, query.table];
  for (const filter of query.filters) {
    const values = normalizeFilter(filter);
    const path = jsonPath(filter.column);
    const expression = "json_extract(row_json, ?)";
    if (filter.operator === "in") {
      where.push(expression + " IN (" + values.map(() => "?").join(",") + ")");
      bindings.push(path, ...values);
    } else if (filter.operator === "is") {
      where.push(expression + (String(filter.value).toLowerCase() === "null" ? " IS NULL" : " = ?"));
      bindings.push(path);
      if (String(filter.value).toLowerCase() !== "null") bindings.push(String(filter.value).toLowerCase() === "true" ? 1 : 0);
    } else {
      const sqlOperator = ({eq:"=",neq:"!=",gt:">",gte:">=",lt:"<",lte:"<=",like:"LIKE",ilike:"LIKE"})[filter.operator];
      where.push(expression + (filter.operator === "ilike" ? " COLLATE NOCASE " : " ") + sqlOperator + " ?");
      let value = values[0];
      if (filter.operator === "like" || filter.operator === "ilike") value = String(value).replaceAll("*", "%");
      bindings.push(path, value);
    }
  }
  const orderSql = [];
  for (const item of query.order) {
    if (!item || !IDENTIFIER.test(item.column) || !["asc","desc"].includes(item.direction) ||
        !["nullsfirst","nullslast"].includes(item.nulls)) fail("invalid_order");
    orderSql.push("json_extract(row_json, ?) " + item.direction.toUpperCase() + " " + (item.nulls === "nullsfirst" ? "NULLS FIRST" : "NULLS LAST"));
    bindings.push(jsonPath(item.column));
  }
  const limit = Number(query.limit), offset = Number(query.offset);
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > 500 || !Number.isSafeInteger(offset) || offset < 0) fail("invalid_pagination");
  let sql = "SELECT row_id, row_json FROM school_rows WHERE " + where.join(" AND ");
  if (orderSql.length) sql += " ORDER BY " + orderSql.join(", ");
  sql += " LIMIT ? OFFSET ?";
  bindings.push(limit, offset);
  return Object.freeze({ sql, bindings: Object.freeze(bindings), columns: Object.freeze([...query.columns]) });
}
export function projectPostgrestRow(row, columns) {
  let parsed;
  try { parsed = JSON.parse(row.row_json); } catch { fail("corrupt_mirror_row"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) fail("invalid_mirror_row");
  if (columns.includes("*")) return parsed;
  const output = {};
  for (const column of columns) if (Object.hasOwn(parsed, column)) output[column] = parsed[column];
  return output;
}
