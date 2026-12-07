import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const preflight = fs.readFileSync(path.resolve(here, '../tools/master-preflight.mjs'), 'utf8');
const tenantDesign = fs.readFileSync(path.resolve(here, '../database/TENANT-ISOLATION-DESIGN.md'), 'utf8');
const roadmap = fs.readFileSync(path.resolve(here, '../IMPLEMENTATION-ROADMAP.md'), 'utf8');
const deploymentModes = fs.readFileSync(path.resolve(here, '../DEPLOYMENT-MODES-AND-PROVISIONING.md'), 'utf8');

test('release preflight explicitly blocks unverified shared and hybrid modes', () => {
  assert.match(preflight, /configuredDeploymentMode === "shared" \|\| configuredDeploymentMode === "hybrid"/);
  assert.match(preflight, /add\("shared\/hybrid tenant isolation release gate", false/);
  assert.match(preflight, /all 30 school tables/);
  assert.match(preflight, /Storage, Realtime and Edge Function tests/);
});

test('tenant isolation remains an explicit design-only release blocker', () => {
  assert.match(tenantDesign, /Status: design and inventory only\. Not an executable migration\./);
  assert.match(tenantDesign, /all 30 tables/);
  assert.match(tenantDesign, /cross-tenant denial tests pass/);
});

test('release roadmap requires disposable-database isolation verification', () => {
  assert.match(roadmap, /cross-tenant denial tests/);
  assert.match(roadmap, /disposable Supabase project/);
  assert.match(roadmap, /shared/);
  assert.match(roadmap, /hybrid centrally hosted application with a dedicated school backend\/data plane/);
});
