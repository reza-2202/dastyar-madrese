import assert from "node:assert/strict";import {boolToD1,boolFromD1,uuid,numericText,jsonText,textArray,intExact,timestamp,dateOnly} from "./supabase-d1-codec.mjs";
assert.equal(boolToD1(true),1);assert.equal(boolToD1(false),0);assert.equal(boolFromD1(1),true);assert.equal(boolFromD1(0),false);assert.throws(()=>boolToD1("false"));assert.throws(()=>boolFromD1("0"));
assert.match(uuid(),/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);assert.equal(uuid("A0B1C2D3-E4F5-4678-9234-123456789ABC"),"a0b1c2d3-e4f5-4678-9234-123456789abc");
for(const x of ["0.000000000000000000123456789","999999999999999999999999999999.999999","-0.125"])assert.equal(numericText(x),x);assert.throws(()=>numericText(0.1));assert.throws(()=>numericText("01.2"));
const j={fa:["سلام",true,null]};assert.deepEqual(JSON.parse(jsonText(j)),j);assert.deepEqual(JSON.parse(textArray(["کلاس ۱","A,B"])),["کلاس ۱","A,B"]);assert.throws(()=>textArray([1]));
assert.equal(intExact(2147483647),2147483647);assert.throws(()=>intExact(2147483648));assert.throws(()=>intExact(Number.MAX_SAFE_INTEGER+1,64));
assert.equal(timestamp("2026-12-03T10:20:30+03:30"),"2026-12-03T10:20:30+03:30");assert.throws(()=>timestamp("2026-12-03 10:20"));assert.equal(dateOnly("2026-12-03"),"2026-12-03");assert.throws(()=>dateOnly("03/12/2026"));
console.log("Supabase/D1 codecs passed: UUID, bool, exact NUMERIC, JSONB, text[], integers, timestamp/date.");
