import test from "node:test";
import assert from "node:assert/strict";
import { parseTomanAmount } from "../src/index.js";

test("accepts positive safe integer Toman amounts without conversion", () => {
  for (const amount of [1, 50000, 1234567, Number.MAX_SAFE_INTEGER]) {
    assert.equal(parseTomanAmount(amount), amount);
  }
});

test("rejects fractional, string, zero, negative and unsafe Toman amounts", () => {
  for (const amount of [0, -1, 1.25, "50000", "", null, undefined, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(parseTomanAmount(amount), null);
  }
});
