// Strict, side-effect-free parser for the existing PWA's PostgREST mutations.
// This module is intentionally not wired to HTTP routes: CRUD remains closed
// until row authorization, atomic D1+journal writes, and failback tests are complete.
import { PWA_API_SCHEMA } from "./live-api-schema.js";

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_BODY_BYTES = 256 * 1024;
const MAX_ROWS = 100;
const MAX_FILTERS = 100;
// The live primary relation was absent in the read-only schema inventory.
// Keep writes closed until its real source schema and failback mapping are proven.
const UNRESOLVED_WRITE_TABLES = new Set(["sa_parent_contacts"]);
const OPERATORS = new Set(["eq","neq","gt","gte","lt","lte","like","ilike","is","in"]);
const CONFLICT_TARGETS = Object.freeze({
  sa_homework_tasks: new Set(["guidance_id"]),
  sa_weekly_schedules: new Set(["class_id,owner"]),
});

function invalid(reason) {
  const error = new TypeError(reason);
  error.code = "invalid_postgrest_write";
  throw error;
}

function parseFilter(column, expression, allowedColumns) {
  if (!allowedColumns.includes(column)) return invalid("unknown_or_forbidden_filter_column");
  if (!IDENTIFIER.test(column)) return invalid("invalid_filter_column");
  const dot = expression.indexOf(".");
  if (dot <= 0) return invalid("filter_operator_required");
  const operator = expression.slice(0, dot).toLowerCase();
  const raw = expression.slice(dot + 1);
  if (!OPERATORS.has(operator) || !raw || raw.length > 2000) return invalid("unsupported_filter");
  if ([...raw].some(char => char.charCodeAt(0) < 32)) return invalid("invalid_filter_value");
  if (operator === "is") {
    const value = raw.toLowerCase();
    if (!["null","true","false"].includes(value)) return invalid("invalid_is_filter");
    return { column, operator, value };
  }
  if (operator === "in") {
    if (!raw.startsWith("(") || !raw.endsWith(")")) return invalid("invalid_in_filter");
    const inner = raw.slice(1, -1);
    if (!inner || inner.length > 2000) return invalid("invalid_in_filter");
    const values = inner.split(",").map(value => value.trim());
    if (values.length > MAX_ROWS || values.some(value => !value || /[()]/.test(value))) return invalid("invalid_in_filter");
    return { column, operator, value: values };
  }
  return { column, operator, value: raw };
}

function parsePrefer(header, method) {
  const tokens = String(header || "").split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  let resolution = "error";
  let returned = "minimal";
  for (const token of tokens) {
    if (token === "resolution=merge-duplicates") {
      if (method !== "POST") return invalid("resolution_not_supported_for_method");
      resolution = "merge-duplicates";
    } else if (token === "resolution=ignore-duplicates") {
      if (method !== "POST") return invalid("resolution_not_supported_for_method");
      resolution = "ignore-duplicates";
    } else if (token === "return=representation") returned = "representation";
    else if (token === "return=minimal") returned = "minimal";
    else if (token === "missing=default") {
      if (method !== "POST") return invalid("missing_default_not_supported_for_method");
    } else if (token.startsWith("count=") || token === "handling=strict") {
      // These response preferences do not change the mutation's row semantics.
    } else {
      return invalid("unsupported_prefer");
    }
  }
  return { resolution, returned };
}

function validateRows(body, schema, method) {
  if (method === "DELETE") {
    if (body !== undefined && body !== null && body !== "") return invalid("delete_body_not_supported");
    return [];
  }
  let value = body;
  if (typeof body === "string") {
    if (new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES) return invalid("payload_too_large");
    try { value = JSON.parse(body); } catch { return invalid("invalid_json"); }
  } else if (body !== undefined) {
    const bytes = new TextEncoder().encode(JSON.stringify(body)).byteLength;
    if (bytes > MAX_BODY_BYTES) return invalid("payload_too_large");
  }
  if (method === "PATCH") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return invalid("patch_requires_object");
    const keys = Object.keys(value);
    if (!keys.length) return invalid("empty_patch");
    if (keys.some(key => !schema.columns.includes(key) || key === schema.primaryKey)) return invalid("unknown_or_forbidden_write_column");
    return [value];
  }
  const rows = Array.isArray(value) ? value : [value];
  if (!rows.length || rows.length > MAX_ROWS) return invalid("invalid_write_row_count");
  for (const row of rows) {
    if (!row || typeof row !== "object" || Array.isArray(row)) return invalid("write_row_must_be_object");
    const keys = Object.keys(row);
    if (!keys.length || keys.some(key => !schema.columns.includes(key))) return invalid("unknown_or_forbidden_write_column");
    if (row[schema.primaryKey] !== undefined &&
        (typeof row[schema.primaryKey] !== "string" || !row[schema.primaryKey].trim() || row[schema.primaryKey].length > 256)) {
      return invalid("invalid_primary_key");
    }
  }
  return rows;
}

export function parsePostgrestWriteRequest(requestLike, body) {
  const request = requestLike instanceof Request ? requestLike : new Request(String(requestLike));
  const method = request.method.toUpperCase();
  if (!["POST","PATCH","DELETE"].includes(method)) return invalid("unsupported_write_method");
  const url = new URL(request.url);
  const parts = url.pathname.split("/");
  const table = parts.length === 4 && parts[1] === "rest" && parts[2] === "v1" ? parts[3] : "";
  const schema = PWA_API_SCHEMA[table];
  if (!schema) return invalid("table_not_allowlisted");
  if (UNRESOLVED_WRITE_TABLES.has(table)) return invalid("write_resource_schema_unresolved");

  const filters = [];
  let select = url.searchParams.get("select") || "*";
  for (const [key, value] of url.searchParams.entries()) {
    if (key === "select") continue;
    if (key === "on_conflict") continue;
    filters.push(parseFilter(key, value, schema.columns));
  }
  if (filters.length > MAX_FILTERS) return invalid("too_many_filters");
  if ((method === "PATCH" || method === "DELETE") && filters.length === 0) return invalid("mutation_filter_required");

  const requestedColumns = select.split(",").map(value => value.trim());
  const columns = requestedColumns.includes("*") ? [...schema.columns] : requestedColumns;
  if (!requestedColumns.length || new Set(requestedColumns).size !== requestedColumns.length ||
      requestedColumns.some(column => column !== "*" && (!IDENTIFIER.test(column) || !schema.columns.includes(column)))) {
    return invalid("unknown_or_forbidden_return_column");
  }

  const conflictRaw = url.searchParams.get("on_conflict");
  let conflictTarget = schema.primaryKey;
  if (conflictRaw !== null) {
    const target = conflictRaw.split(",").map(value => value.trim()).join(",");
    if (!CONFLICT_TARGETS[table]?.has(target)) return invalid("unsupported_conflict_target");
    conflictTarget = target;
  }
  const prefer = parsePrefer(request.headers.get("Prefer"), method);
  if (method === "POST" && prefer.resolution === "merge-duplicates" && !conflictTarget) {
    return invalid("missing_conflict_target");
  }
  const rows = validateRows(body, schema, method);
  return Object.freeze({
    method, table, primaryKey: schema.primaryKey, conflictTarget,
    filters: Object.freeze(filters), rows: Object.freeze(rows),
    returningColumns: Object.freeze(columns), resolution: prefer.resolution,
    returnMode: prefer.returned,
  });
}
