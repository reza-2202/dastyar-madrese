import {randomUUID} from "node:crypto";
export function boolToD1(v){if(v===true||v===1)return 1;if(v===false||v===0)return 0;throw TypeError("boolean required")}
export function boolFromD1(v){if(v===1)return true;if(v===0)return false;throw TypeError("D1 boolean must be 0/1")}
export function uuid(v=randomUUID()){if(typeof v!=="string"||! /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v))throw TypeError("invalid UUID");return v.toLowerCase()}
export function numericText(v){if(typeof v!=="string"&&typeof v!=="bigint")throw TypeError("PostgreSQL NUMERIC must never pass through JS Number");const s=String(v);if(!/^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(s))throw TypeError("invalid exact decimal");return s}
export function jsonText(v){const s=typeof v==="string"?v:JSON.stringify(v);return JSON.stringify(JSON.parse(s))}
export function textArray(v){if(typeof v==="string")v=JSON.parse(v);if(!Array.isArray(v)||v.some(x=>typeof x!=="string"))throw TypeError("text[] must be string array");return JSON.stringify(v)}
export function intExact(v,bits=32){if(!Number.isSafeInteger(v))throw TypeError("safe integer required");const lo=bits===64?Number.MIN_SAFE_INTEGER:-2147483648,hi=bits===64?Number.MAX_SAFE_INTEGER:2147483647;if(v<lo||v>hi)throw RangeError("integer out of range");return v}
export function timestamp(v){if(typeof v!=="string"||!/^\d{4}-\d\d-\d\dT/.test(v)||!/(Z|[+-]\d\d:\d\d)$/i.test(v)||isNaN(Date.parse(v)))throw TypeError("timezone-aware ISO timestamp required");return v}
export function dateOnly(v){if(typeof v!=="string"||!/^\d{4}-\d\d-\d\d$/.test(v)||isNaN(Date.parse(v+"T00:00:00Z")))throw TypeError("YYYY-MM-DD required");return v}
