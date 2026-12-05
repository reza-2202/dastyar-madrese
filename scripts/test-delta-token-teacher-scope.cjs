'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

const migrationPath = path.join(__dirname, '..', 'supabase', 'migrations', '20261205113000_align_delta_token_teacher_scope.sql');
const migration = fs.readFileSync(migrationPath, 'utf8');
const rollbackPath = path.join(__dirname, '..', 'supabase', 'rollback', 'rollback_issue_sa_student_photo_token_20261205.sql');
const rollback = fs.readFileSync(rollbackPath, 'utf8');
const client = new Client({ connectionString: process.env.PG_URL || 'postgresql://lab:lab-only-password@localhost:5432/replication_lab' });

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function tokenClasses(username, password) {
  const issued = await client.query('select public.issue_sa_student_photo_token($1, $2) as token', [username, password]);
  const result = await client.query('select class_ids, role, expires_at from public.sa_student_photo_tokens where token = $1', [issued.rows[0].token]);
  assert(result.rowCount === 1, 'issued token was not persisted');
  return result.rows[0];
}

(async () => {
  await client.connect();
  await client.query(`
    CREATE TABLE public.sa_users (
      id text PRIMARY KEY, username text NOT NULL, full_name text NOT NULL,
      role text NOT NULL, password text, class_ids text[]
    );
    CREATE TABLE public.sa_classes (
      id text PRIMARY KEY, teacher_user text, teacher_name text
    );
    CREATE TABLE public.sa_student_photo_tokens (
      id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
      token text NOT NULL UNIQUE, user_id text NOT NULL, username text NOT NULL,
      role text NOT NULL, class_ids text[] NOT NULL,
      expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  await client.query(migration);

  await client.query(`
    INSERT INTO public.sa_users VALUES
      ('t-fallback','teacher.one','Teacher One','teacher','test-pass',NULL),
      ('t-explicit','teacher.two','Teacher Two','teacher','test-pass',ARRAY['explicit-class']),
      ('t-stale','teacher.three','Teacher Three','teacher','test-pass',ARRAY['deleted-class']),
      ('t-empty','teacher.four','Teacher Four','teacher','test-pass',NULL),
      ('admin-1','school.admin','School Admin','admin','test-pass',NULL);
    INSERT INTO public.sa_classes VALUES
      ('class-user',' teacher.one ','Someone Else'),
      ('class-name','someone-else',' teacher one '),
      ('explicit-class','someone-else','Someone Else'),
      ('class-fallback','teacher.two','Teacher Two'),
      ('class-after-stale','teacher.three','Teacher Three'),
      ('unrelated','other.teacher','Other Teacher');
  `);

  const fallback = await tokenClasses('teacher.one', 'test-pass');
  assert(JSON.stringify([...fallback.class_ids].sort()) === JSON.stringify(['class-name','class-user']), 'empty class_ids did not resolve exact teacher_user/teacher_name assignments');
  assert(fallback.role === 'teacher', 'teacher role was not preserved');
  assert(new Date(fallback.expires_at).getTime() > Date.now(), 'token expiry was not set');

  const explicit = await tokenClasses('teacher.two', 'test-pass');
  assert(JSON.stringify(explicit.class_ids) === JSON.stringify(['explicit-class']), 'valid explicit class_ids must take precedence over fallback matches');

  const stale = await tokenClasses('teacher.three', 'test-pass');
  assert(JSON.stringify(stale.class_ids) === JSON.stringify(['class-after-stale']), 'stale class_ids did not use the frontend-equivalent fallback');

  const empty = await tokenClasses('teacher.four', 'test-pass');
  assert(empty.class_ids.length === 0, 'unassigned teacher unexpectedly received a class scope');

  const admin = await tokenClasses('school.admin', 'test-pass');
  assert(admin.role === 'admin' && admin.class_ids.length === 0, 'admin scope/role behavior changed');

  let rejected = false;
  try { await tokenClasses('teacher.one', 'wrong-pass'); } catch (_) { rejected = true; }
  assert(rejected, 'invalid password unexpectedly issued a token');

  await client.query(rollback);
  const rolledBack = await tokenClasses('teacher.one', 'test-pass');
  assert(rolledBack.class_ids.length === 0, 'rollback did not restore the pre-change token scope');

  console.log('Delta token teacher-scope regression tests passed (9 assertions groups, including rollback).');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  await client.end().catch(() => {});
});
