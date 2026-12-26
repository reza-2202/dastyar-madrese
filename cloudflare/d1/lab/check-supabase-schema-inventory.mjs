import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const manifestPath = resolve(here, "supabase_authoritative_schema_2026-12-03.json");
const snapshotPath = resolve(here, "20261201_school_d1_current_schema_snapshot.sql");
const source = JSON.parse(await readFile(manifestPath, "utf8"));
const sql = await readFile(snapshotPath, "utf8");

assert.match(source.authority, /Supabase public schema is the sole source of truth/i);

function splitDefinitions(input) {
  const parts = [];
  let current = "";
  let depth = 0;
  let quote = null;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if ((ch === "'" || ch === '"') && input[i - 1] !== "\\") {
      if (quote === ch) quote = null;
      else if (quote === null) quote = ch;
    }
    if (quote === null) {
      if (ch === "(") depth += 1;
      else if (ch === ")") depth -= 1;
      else if (ch === "," && depth === 0) {
        parts.push(current.trim());
        current = "";
        continue;
      }
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

const d1Tables = new Map();
const createTable = /CREATE TABLE\s+(?:IF NOT EXISTS\s+)?(?:"([^"]+)"|([A-Za-z0-9_]+))\s*\(([\s\S]*?)\);/gi;
for (const match of sql.matchAll(createTable)) {
  const table = match[1] ?? match[2];
  if (!table.startsWith("sa_")) continue;
  const columns = splitDefinitions(match[3])
    .filter((definition) => !/^(PRIMARY|FOREIGN|UNIQUE|CHECK|CONSTRAINT)\b/i.test(definition))
    .map((definition) => {
      const column = definition.match(/^"?([A-Za-z0-9_]+)"?\s+/);
      assert.ok(column, `Could not parse D1 column in ${table}: ${definition}`);
      return column[1];
    });
  d1Tables.set(table, columns);
}

const sourceTables = source.tables.map((table) => table.name).sort();
const d1Names = [...d1Tables.keys()].sort();
assert.deepEqual(d1Names, sourceTables, "D1 table inventory must exactly match Supabase; Supabase is authoritative.");

for (const table of source.tables) {
  const expected = source.columns
    .filter((column) => column.table === table.name)
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((column) => column.name);
  const actual = d1Tables.get(table.name);
  assert.deepEqual(actual, expected, `D1 columns/order must match Supabase for ${table.name}`);
}

assert.equal(source.tables.length, 25, "Unexpected Supabase source table count; refresh the manifest after review.");
assert.equal(source.columns.length, 290, "Unexpected Supabase source column count; refresh the manifest after review.");

console.log(`Supabase-authoritative D1 inventory parity passed: ${source.tables.length} tables, ${source.columns.length} columns.`);
