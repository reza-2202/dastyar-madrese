'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { Client } = require('pg');

const html = fs.readFileSync('index.html', 'utf8');
const migration = fs.readFileSync('supabase/migrations/20261205180000_minimal_realtime_sync_pulse.sql', 'utf8');

function section(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert(start >= 0 && end > start, 'Could not isolate ' + startMarker);
  return source.slice(start, end);
}

const realtime = section(html, 'function ensureSchoolDocumentRealtimeSync(){', 'var __dastyarDocumentCounterFallbackTimer=null;');
assert(realtime.includes("table:'sa_sync_pulse'"), 'Realtime must subscribe to the minimal pulse table');
assert(realtime.includes("event:'UPDATE'"), 'Realtime pulse subscription must listen only for updates');
assert(!realtime.includes('var watchedTables='), 'The 17 full-row table subscriptions must be removed');
assert(realtime.includes('queueDastyarMinimalRealtimeSync();'), 'A pulse must trigger the authorized delta sync');
assert(html.includes('window.__dastyarDeltaSyncNow=syncDelta;'), 'The token-authorized Delta RPC must remain the only record-detail sync path');
assert(html.includes('window.__dastyarPulseSyncActive'), 'Pulse-triggered Delta sync must be de-duplicated');
assert(html.includes('tables:Object.keys(grouped)'), 'Delta application must report the changed table names');
assert(html.includes("changedTables.indexOf('sa_users')>=0||changedTables.indexOf('sa_classes')>=0"), 'Manager teacher/class selectors must still refresh after user or class changes');
assert(html.includes('if(__dastyarPulseSyncVersion>__dastyarPulseSyncHandledVersion)scheduleDastyarMinimalRealtimeSync();'), 'Pulses arriving during an active sync must trigger a follow-up pass');
assert(migration.includes('ENABLE ROW LEVEL SECURITY'), 'Pulse table must have RLS enabled');
assert(migration.includes('TO anon, authenticated'), 'Only the low-sensitivity pulse signal is readable by app roles');
assert(migration.includes('GRANT SELECT ON TABLE public.sa_sync_pulse TO anon, authenticated'), 'Realtime clients need SELECT on the signal table');
assert(migration.includes('REVOKE ALL ON TABLE public.sa_sync_pulse FROM PUBLIC, anon, authenticated'), 'App roles must not write the signal table');
assert(migration.includes('AFTER INSERT ON public.sa_sync_changes'), 'Only committed change-log inserts should advance the pulse');
assert(migration.includes('GREATEST(public.sa_sync_pulse.seq, EXCLUDED.seq)'), 'Out-of-order pulse updates must never move the cursor backwards');
assert(migration.includes('ALTER PUBLICATION supabase_realtime ADD TABLE public.sa_sync_pulse'), 'Supabase Realtime publication must include the pulse table');
assert(!migration.includes('GRANT SELECT ON TABLE public.sa_sync_changes'), 'Change-log identifiers and class scopes must not be exposed through table grants');
const dashboardDelta = section(html, 'async function refreshDashboardEvaluationDisciplineCache(force){', '// مدیر در زمان باز بودن برنامه');
assert.ok(dashboardDelta.includes('window.__dastyarDeltaSyncNow()'), 'dashboard evaluation/discipline refresh must use incremental sync');
assert.ok(!dashboardDelta.includes("sb.from('sa_evaluations').select('*')"), 'dashboard must not reread all evaluation rows');
assert.ok(!dashboardDelta.includes("sb.from('sa_discipline').select('*')"), 'dashboard must not reread all discipline rows');
const managerQaDelta = section(html, 'async function refreshAdminQaAfterTeacherSync(force){', '// دریافت تغییرات این جدول‌ها');
assert.ok(managerQaDelta.includes('window.__dastyarDeltaSyncNow()'), 'manager Realtime QA refresh must use incremental sync');
assert.ok(!managerQaDelta.includes("sb.from('sa_activities').select('*')"), 'manager Realtime must not reread all activity rows');
assert.ok(!managerQaDelta.includes("sb.from('sa_evaluations').select('*')"), 'manager Realtime must not reread all evaluation rows');
assert.ok(!managerQaDelta.includes("sb.from('sa_discipline').select('*')"), 'manager Realtime must not reread all discipline rows');


async function main() {
  assert(process.env.PG_URL, 'PG_URL is required for the isolated PostgreSQL migration test');
  const client = new Client({ connectionString: process.env.PG_URL });
  await client.connect();
  try {
    await client.query(`
      DROP TABLE IF EXISTS public.sa_sync_changes CASCADE;
      DROP TABLE IF EXISTS public.sa_sync_pulse CASCADE;
      DROP FUNCTION IF EXISTS public.bump_sa_sync_pulse() CASCADE;
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
      END $$;
      CREATE TABLE public.sa_sync_changes (
        seq bigint PRIMARY KEY,
        table_name text NOT NULL,
        record_id text NOT NULL,
        operation text NOT NULL,
        changed_at timestamptz NOT NULL DEFAULT now(),
        scope_class_ids text[] NOT NULL DEFAULT '{}'::text[]
      );
    `);
    await client.query(migration);
    const pulse = await client.query('SELECT id, seq FROM public.sa_sync_pulse');
    assert.equal(pulse.rows.length, 1, 'exactly one public pulse row must exist');
    assert.equal(Number(pulse.rows[0].seq), 0, 'fresh pulse must start at the current change-log high-water mark');
    await client.query("INSERT INTO public.sa_sync_changes(seq,table_name,record_id,operation) VALUES (7,'sa_attendance','private-record-id','INSERT')");
    await client.query("INSERT INTO public.sa_sync_changes(seq,table_name,record_id,operation) VALUES (8,'sa_scores','another-private-id','UPDATE')");
    await client.query("INSERT INTO public.sa_sync_changes(seq,table_name,record_id,operation) VALUES (6,'sa_attendance','old-private-id','DELETE')");
    const advanced = await client.query('SELECT id, seq FROM public.sa_sync_pulse');
    assert.equal(Number(advanced.rows[0].seq), 8, 'pulse must advance monotonically and ignore stale sequence values');

    await client.query('SET ROLE anon');
    const visible = await client.query('SELECT id, seq FROM public.sa_sync_pulse');
    assert.equal(Number(visible.rows[0].seq), 8, 'anon may read only the minimal pulse');
    const grants = await client.query(`
      SELECT
        has_table_privilege('anon','public.sa_sync_changes','SELECT') AS can_read_change_log,
        has_table_privilege('anon','public.sa_sync_pulse','UPDATE') AS can_update_pulse,
        has_table_privilege('anon','public.sa_sync_pulse','INSERT') AS can_insert_pulse,
        (SELECT relrowsecurity FROM pg_class WHERE oid='public.sa_sync_pulse'::regclass) AS rls_enabled
    `);
    assert.equal(grants.rows[0].can_read_change_log, false, 'anon must not read record IDs or class scopes');
    assert.equal(grants.rows[0].can_update_pulse, false, 'anon must not update the pulse');
    assert.equal(grants.rows[0].can_insert_pulse, false, 'anon must not insert pulse rows');
    assert.equal(grants.rows[0].rls_enabled, true, 'RLS must be enabled');
    await client.query('RESET ROLE');
    console.log('Minimal Realtime pulse migration checks passed.');
  } finally {
    await client.end();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
