import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const baseline = fs.readFileSync(path.resolve(here, '../database/schema-baseline.sql'), 'utf8');
const inventory = fs.readFileSync(path.resolve(here, '../database/TENANT-ISOLATION-DESIGN.md'), 'utf8');

function sort(values) {
  return values.map((value) => value.toLowerCase()).sort();
}

function normalizedColumns(value) {
  return value.split(',').map((column) => column.trim().replace(/"/g, '').toLowerCase()).join(',');
}

test('tenant-isolation inventory accounts for every school table in the clean schema baseline', () => {
  const baselineTables = [...baseline.matchAll(
    /^CREATE TABLE IF NOT EXISTS\s+((?:public|dastyar_private)\.[a-z_][a-z0-9_]*)/gim
  )].map((match) => match[1]);
  const inventoryTables = [...inventory.matchAll(
    /^\|\s*(public|dastyar_private)\s*\|\s*([a-z_][a-z0-9_]*)\s*\|/gm
  )].map((match) => match[1] + '.' + match[2]);

  assert.equal(baselineTables.length, 30, 'baseline school-table count changed; review tenant inventory');
  assert.equal(inventoryTables.length, 30, 'tenant inventory must enumerate exactly 30 current school tables');
  assert.deepEqual(sort(inventoryTables), sort(baselineTables),
    'every baseline table must have an explicit tenant-ownership decision');
});

test('tenant isolation remains explicitly design-only until a reviewed migration exists', () => {
  assert.match(inventory, /Status: design and inventory only\. Not an executable migration\./);
  assert.match(inventory, /shared and hybrid profiles remain \*\*not production-ready\*\*/i);
});

test('school baseline declares referenced primary or unique keys before foreign keys', () => {
  const tableNames = new Set([...baseline.matchAll(
    /^CREATE TABLE IF NOT EXISTS\s+(public|dastyar_private)\.([a-z_][a-z0-9_]*)/gim
  )].map((match) => match[1].toLowerCase() + '.' + match[2].toLowerCase()));

  const keys = [...baseline.matchAll(
    /^ALTER TABLE\s+(public|dastyar_private)\.([a-z_][a-z0-9_]*)\s+ADD CONSTRAINT\s+[a-z_][a-z0-9_]*\s+(?:PRIMARY KEY|UNIQUE)\s*\(([^)]*)\)\s*;/gim
  )].map((match) => ({
    position: match.index,
    table: match[1].toLowerCase() + '.' + match[2].toLowerCase(),
    columns: normalizedColumns(match[3])
  }));

  const foreignKeys = [...baseline.matchAll(
    /^ALTER TABLE\s+(public|dastyar_private)\.([a-z_][a-z0-9_]*)\s+ADD CONSTRAINT\s+[a-z_][a-z0-9_]*\s+FOREIGN KEY\s*\(([^)]*)\)\s+REFERENCES\s+(?:(public|dastyar_private)\.)?([a-z_][a-z0-9_]*)\s*\(([^)]*)\)/gim
  )];

  assert.ok(foreignKeys.length > 0, 'baseline parser must discover foreign keys; an empty scan is not a pass');

  for (const foreignKey of foreignKeys) {
    const referencedTable = (foreignKey[4] || 'public').toLowerCase() + '.' + foreignKey[5].toLowerCase();
    if (!tableNames.has(referencedTable)) continue; // Supabase platform tables are supplied by the target platform.
    const referencedColumns = normalizedColumns(foreignKey[6]);
    const matchingKey = keys.filter((key) =>
      key.table === referencedTable && key.columns === referencedColumns
    );
    assert.ok(matchingKey.some((key) => key.position < foreignKey.index),
      'referenced key must exist before foreign key: ' + referencedTable + '(' + referencedColumns + ')');
  }
});
