const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RFC3339_WITH_ZONE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i;
const PG_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const INT64_MIN = -(2n ** 63n);
const INT64_MAX = (2n ** 63n) - 1n;
export const SQL_NULL = Symbol("SQL_NULL");

function assertJsonType(value, expectedType) {
  if (expectedType === "array" && !Array.isArray(value)) throw new TypeError("expected_json_array");
  if (expectedType === "object" && (value === null || typeof value !== "object" || Array.isArray(value))) {
    throw new TypeError("expected_json_object");
  }
  if (expectedType === "string_array" &&
      (!Array.isArray(value) || value.some(item => typeof item !== "string"))) {
    throw new TypeError("expected_string_array");
  }
}

export function encodeJsonText(value, expectedType = "any") {
  if (value === SQL_NULL) return null;
  if (value === undefined) throw new TypeError("undefined_is_not_json");
  assertJsonType(value, expectedType);
  const encoded = JSON.stringify(value);
  if (typeof encoded !== "string") throw new TypeError("invalid_json_value");
  return encoded;
}

export function decodeJsonText(value, expectedType = "any") {
  if (value === null) return SQL_NULL; // SQL NULL remains distinct from the JSON text "null".
  if (typeof value !== "string") throw new TypeError("json_storage_must_be_text");
  let parsed;
  try { parsed = JSON.parse(value); } catch { throw new TypeError("invalid_json_storage"); }
  assertJsonType(parsed, expectedType);
  return parsed;
}

export function encodePgBoolean(value) {
  if (value === null) return null;
  if (typeof value !== "boolean") throw new TypeError("expected_boolean");
  return value ? 1 : 0;
}

export function decodePgBoolean(value) {
  if (value === null) return null;
  if (value === true || value === 1) return true;
  if (value === false || value === 0) return false;
  throw new TypeError("invalid_sqlite_boolean");
}

export function encodeTextArray(value) {
  if (value === null || value === SQL_NULL) return null;
  return encodeJsonText(value, "string_array");
}

export function decodeTextArray(value) {
  return decodeJsonText(value, "string_array");
}

export function validateUuid(value) {
  if (typeof value !== "string" || !UUID_RE.test(value)) throw new TypeError("invalid_uuid");
  return value.toLowerCase();
}

export function validatePgDate(value) {
  if (typeof value !== "string") throw new TypeError("invalid_date");
  const match = PG_DATE_RE.exec(value);
  if (!match) throw new TypeError("invalid_date");
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new TypeError("invalid_date");
  }
  return value;
}

export function validateTimestamptz(value) {
  if (typeof value !== "string" || !RFC3339_WITH_ZONE_RE.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new TypeError("timestamp_requires_valid_timezone_offset");
  }
  // Preserve the original precision and offset; do not round PostgreSQL microseconds to JS milliseconds.
  return value;
}

export function encodeInt64(value) {
  if (!(typeof value === "bigint" || typeof value === "string" ||
        (typeof value === "number" && Number.isSafeInteger(value)))) {
    throw new TypeError("int64_must_be_exact");
  }
  const text = String(value);
  if (!/^-?(0|[1-9]\d*)$/.test(text)) throw new TypeError("invalid_int64");
  const parsed = BigInt(text);
  if (parsed < INT64_MIN || parsed > INT64_MAX) throw new RangeError("int64_out_of_range");
  return parsed.toString();
}

export function decodeInt64(value) {
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "bigint") {
    throw new TypeError("invalid_int64_storage");
  }
  return encodeInt64(value);
}
