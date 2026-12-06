'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const start = html.indexOf('async function applyDeltaPage(events)');
const end = html.indexOf('var deltaUiTimer', start);
assert.ok(start >= 0 && end > start, 'applyDeltaPage should be present in the main app');
const source = html.slice(start, end);

let selectCalls = 0;
const context = {
  TABLES: { sa_attendance: { key: 'attendance', pk: 'id' } },
  cache: { attendance: [] },
  sb: {
    from(table) {
      return {
        select() {
          return {
            in: async (_pk, ids) => {
              selectCalls++;
              return { data: ids.map(id => ({ id, student_id: 'student-' + id })), error: null };
            }
          };
        }
      };
    }
  },
  removeCacheRow(key, pk, id) {
    const before = (context.cache[key] || []).length;
    context.cache[key] = (context.cache[key] || []).filter(row => String(row[pk]) !== String(id));
    return context.cache[key].length !== before;
  },
  removeStudentDependents() {},
  upsertCacheRow(key, pk, row) {
    const rows = context.cache[key] || (context.cache[key] = []);
    const index = rows.findIndex(item => String(item[pk]) === String(row[pk]));
    if (index >= 0) rows[index] = row; else rows.push(row);
  }
};
vm.runInNewContext(source + '\nthis.applyDeltaPage = applyDeltaPage;', context);

(async () => {
  context.cache.attendance = [{ id: 'old-row' }];
  const reset = await context.applyDeltaPage([
    { table_name: 'sa_attendance', record_id: '*', operation: 'RESET', seq: 1 }
  ]);
  assert.equal(reset.changed, true, 'RESET must mark the local cache as changed');
  assert.deepEqual(Array.from(context.cache.attendance), [], 'RESET must clear the cached table');
  assert.equal(selectCalls, 0, 'RESET alone must not trigger a full table read');

  const special = await context.applyDeltaPage([
    { table_name: 'sa_homework_tasks', record_id: '*', operation: 'RESET', seq: 2 }
  ]);
  assert.equal(special.changed, true, 'special-table RESET must trigger UI refresh');
  assert.equal(special.special.sa_homework_tasks, true, 'special-table RESET must use its existing refresh path');

  context.cache.attendance = [{ id: 'old-row' }];
  const mixed = await context.applyDeltaPage([
    { table_name: 'sa_attendance', record_id: '*', operation: 'RESET', seq: 3 },
    { table_name: 'sa_attendance', record_id: 'new-row', operation: 'INSERT', seq: 4 }
  ]);
  assert.equal(mixed.changed, true);
  assert.deepEqual(Array.from(context.cache.attendance).map(x => x.id), ['new-row'], 'RESET followed by INSERT must retain only the new row');
  assert.equal(selectCalls, 1, 'only the explicit post-reset row should be fetched');

  assert.ok(html.includes("changedTables.indexOf('sa_users')>=0"), 'user class assignments should refresh after rollover');
  assert.ok(html.includes("sb.from('sa_users').select('*').eq('id',user.id).maybeSingle()"), 'teacher session should refresh its own class scope');
  const migration = fs.readFileSync('supabase/migrations/20261206143000_academic_year_archive_and_rollover.sql', 'utf8');
  assert.ok(migration.includes("'RESET'::text"), 'sync operation constraint must permit RESET');
  assert.ok(migration.includes('sa_rollover_school_year'), 'atomic year rollover RPC must exist');
  assert.ok(migration.includes('TRUNCATE TABLE'), 'bulk historical reset must avoid per-row delete events');
  assert.ok(migration.includes('v_old_row'), 'sync change capture must include the previous class scope on UPDATE');
  assert.ok(migration.includes('guard_sa_current_class_id'), 'stale offline rows for deleted class IDs must be rejected');
  assert.ok(migration.includes('guard_sa_score_rollover_timestamp'), 'stale score updates from the previous year must be rejected');
  const truncateBlock = migration.slice(migration.indexOf('TRUNCATE TABLE'), migration.indexOf('v_scope_class_ids :=', migration.indexOf('TRUNCATE TABLE')));
  assert.ok(!truncateBlock.includes('sa_competencies'), 'long-term competencies must be preserved across years');

  console.log('Incremental RESET and academic-year rollover tests passed.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
