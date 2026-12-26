import test from "node:test";
import assert from "node:assert/strict";
import {
  SQL_NULL, encodeJsonText, decodeJsonText, encodePgBoolean, decodePgBoolean,
  encodeTextArray, decodeTextArray, validateUuid, validatePgDate,
  validateTimestamptz, encodeInt64, decodeInt64
} from "../src/pg-compat.js";

test("JSON object, array, JSON null and SQL NULL remain distinguishable", () => {
  assert.deepEqual(decodeJsonText(encodeJsonText({ monday_1: "Math" }), "object"), { monday_1: "Math" });
  assert.deepEqual(decodeJsonText(encodeTextArray(["c1", "c2"])), ["c1", "c2"]);
  assert.equal(decodeJsonText("null"), null);
  assert.equal(decodeJsonText(null), SQL_NULL);
  assert.equal(encodeJsonText(SQL_NULL), null);
  assert.equal(encodeTextArray(null), null);
  assert.throws(() => encodeJsonText([], "object"), /expected_json_object/);
  assert.throws(() => encodeJsonText({ a: 1 }, "array"), /expected_json_array/);
  assert.throws(() => decodeJsonText('{"x":', "object"), /invalid_json_storage/);
  assert.throws(() => encodeTextArray(["ok", 1]), /expected_string_array/);
});

test("PostgreSQL booleans map strictly to SQLite 0/1", () => {
  assert.equal(encodePgBoolean(true), 1);
  assert.equal(encodePgBoolean(false), 0);
  assert.equal(decodePgBoolean(1), true);
  assert.equal(decodePgBoolean(0), false);
  assert.equal(decodePgBoolean(null), null);
  for (const value of ["true", "1", 2, undefined]) assert.throws(() => encodePgBoolean(value));
  for (const value of ["1", 2, undefined]) assert.throws(() => decodePgBoolean(value));
});

test("UUIDs are validated and normalized without generating replacements", () => {
  assert.equal(validateUuid("550E8400-E29B-41D4-A716-446655440000"), "550e8400-e29b-41d4-a716-446655440000");
  assert.throws(() => validateUuid("not-a-uuid"), /invalid_uuid/);
});

test("date-only values reject impossible calendar dates", () => {
  assert.equal(validatePgDate("2026-12-02"), "2026-12-02");
  assert.throws(() => validatePgDate("2026-02-29"), /invalid_date/);
  assert.throws(() => validatePgDate("02/12/2026"), /invalid_date/);
});

test("timestamptz requires an explicit zone and preserves microseconds", () => {
  const value = "2026-12-02T10:20:30.123456+03:30";
  assert.equal(validateTimestamptz(value), value);
  assert.throws(() => validateTimestamptz("2026-12-02T10:20:30"), /timezone_offset/);
  assert.throws(() => validateTimestamptz("not-a-time"), /timezone_offset/);
});

test("int8 values remain exact decimal strings across the full signed range", () => {
  assert.equal(encodeInt64("9223372036854775807"), "9223372036854775807");
  assert.equal(encodeInt64("-9223372036854775808"), "-9223372036854775808");
  assert.equal(decodeInt64(42), "42");
  assert.equal(encodeInt64(42), "42");
  assert.throws(() => encodeInt64(Number.MAX_SAFE_INTEGER + 1), /int64_must_be_exact/);
  assert.throws(() => encodeInt64("9223372036854775808"), /int64_out_of_range/);
  assert.throws(() => encodeInt64("01"), /invalid_int64/);
});
