import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const baseline = fs.readFileSync(path.resolve(here, '../database/schema-baseline.sql'), 'utf8');
const review = fs.readFileSync(path.resolve(here, '../SECURITY-REVIEW.md'), 'utf8');
const tenantDesign = fs.readFileSync(path.resolve(here, '../database/TENANT-ISOLATION-DESIGN.md'), 'utf8');
const roadmap = fs.readFileSync(path.resolve(here, '../IMPLEMENTATION-ROADMAP.md'), 'utf8');

test('security review explicitly records the legacy custom password authentication blocker', () => {
  assert.match(baseline, /CREATE TABLE IF NOT EXISTS public\.sa_users[\s\S]*?\bpassword\s+text\b/i,
    'baseline change detected: re-review authentication schema before changing this guard');
  assert.match(review, /own `sa_users` login model/i);
  assert.match(tenantDesign, /replace custom password auth before shared use/i);
  assert.match(roadmap, /Remove plaintext password storage/i);
});

test('baseline broad anonymous policies remain explicitly documented as unsafe for multi-school release', () => {
  assert.match(baseline, /CREATE POLICY sa_students_all ON public\.sa_students[\s\S]*?TO public USING \(true\) WITH CHECK \(true\)/i);
  assert.match(baseline, /CREATE POLICY sa_users_all ON public\.sa_users[\s\S]*?TO public USING \(true\) WITH CHECK \(true\)/i);
  assert.match(baseline, /CREATE POLICY \"school finance access\" ON public\.sa_finance[\s\S]*?TO anon, authenticated USING \(true\) WITH CHECK \(true\)/i);
  assert.match(review, /RLS for every exposed table/i);
  assert.match(tenantDesign, /shared and hybrid profiles remain \*\*not production-ready\*\*/i);
});

test('security review keeps exposed Storage and SECURITY DEFINER findings visible', () => {
  assert.match(review, /SECURITY DEFINER functions executable by the `anon` role/i);
  assert.match(review, /Public upload teacher documents/i);
  assert.match(review, /Storage policies/i);
  assert.match(baseline, /CREATE POLICY "Public upload teacher documents" ON storage\.objects/i);
});

test('security posture cannot be described as production-ready while known blockers remain', () => {
  assert.match(roadmap, /no unresolved critical\/high security findings/i);
  assert.match(tenantDesign, /Not an executable migration/i);
  assert.match(review, /Findings requiring review before commercial release/i);
});
