'use strict';
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const scripts = [...html.matchAll(/<script\\b([^>]*)>([\\s\\S]*?)<\\/script\\s*>/gi)].map(match => match[2] || '');
const core = scripts.find(source => source.includes('Supabase-compatible REST client'));
if (!core) throw new Error('Offline REST client script was not found.');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const syncStart = core.indexOf('async function syncQueue()');
const syncEnd = core.indexOf('function queueFingerprint', syncStart);
assert(syncStart >= 0 && syncEnd > syncStart, 'syncQueue boundaries were not found');
const syncBody = core.slice(syncStart, syncEnd);
assert(!syncBody.includes("sa_users"), 'syncQueue still performs a separate sa_users probe');
assert(syncBody.includes('await syncOne(item);') && syncBody.includes('noteServerProbeSuccess();'), 'successful queued writes do not clear recovered local-only state');
assert(core.includes('function scheduleServerRecoveryRetry(delay)'), 'bounded recovery scheduler is missing');
assert(core.includes("global.localStorage.getItem('dastyar_manual_offline')==='1'"), 'recovery does not respect manual offline mode');
assert(core.includes('quota?3600000:900000'), 'recovery backoff is not bounded');
assert(core.includes("if(isServerLimitFailure({status:res.status,message:String(msg)}))activateServerLimitMode()"), 'GET quota responses do not activate local-only protection');

const attendanceStart = html.indexOf('async function flushPendingAttendanceToServer(){');
const attendanceEnd = html.indexOf('async function reloadAll(){', attendanceStart);
assert(attendanceStart >= 0 && attendanceEnd > attendanceStart, 'attendance flush function was not found');
const attendanceSource = html.slice(attendanceStart, attendanceEnd);

function makeContext(options = {}) {
  const values = new Map();
  if (options.queue) values.set('dastyar_pending_attendance_v1', JSON.stringify(options.queue));
  if (options.manualOffline) values.set('dastyar_manual_offline', '1');
  if (options.quota) values.set('dastyar_server_restricted_v1', '1');
  const localStorage = {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key)
  };
  const calls = { fetch: [], scheduled: 0, success: 0, localOnly: 0 };
  const window = {
    DastyarOffline: {
      scheduleRecovery: () => { calls.scheduled++; },
      noteServerProbeSuccess: () => { calls.success++; },
      setLocalOnly: value => { if (value) calls.localOnly++; },
      isLocalOnly: () => !!options.localOnly
    }
  };
  const sandbox = {
    window,
    navigator: { onLine: true },
    localStorage,
    SB_URL: 'https://school.example',
    SB_KEY: 'test-key',
    cache: {
      users: [], classes: [], students: [], attendance: options.cacheAttendance || [],
      scores: [], competencies: [], activities: [], evaluations: [], discipline: [],
      finance: [], documents: [], parent_contacts: []
    },
    isAppOfflineNow: () => !!options.localOnly,
    fetch: options.fetch || (async (url, init) => {
      calls.fetch.push({ url: String(url), init });
      return { ok: true, status: 201, text: async () => '[]' };
    }),
    console: { warn() {}, log() {} }
  };
  vm.runInNewContext(attendanceSource + '\nthis.runFlush = flushPendingAttendanceToServer;', sandbox);
  return { sandbox, values, calls, localStorage };
}

function row(id, studentId, status = 'present') {
  return { id, student_id: studentId, class_id: 'class-1', date: '2026-12-05', status };
}

(async () => {
  // Local-only / manual-offline mode must never attempt the standalone attendance writes.
  {
    const queue = [{ class_id: 'class-1', date: '2026-12-05', rows: [row('a', 's1')], deleteStudentIds: [] }];
    const ctx = makeContext({ queue, localOnly: true });
    const result = await ctx.sandbox.runFlush();
    assert(ctx.calls.fetch.length === 0, 'attendance attempted a network request in local-only mode');
    assert(result.left === null, 'local-only guard returned a misleading queue count');
    assert(ctx.values.get('dastyar_pending_attendance_v1') === JSON.stringify(queue), 'local-only guard changed the attendance queue');
    assert(ctx.calls.scheduled === 1, 'local-only attendance did not request a bounded recovery retry');
  }

  // Manual offline is a separate user choice and must not be overridden by automatic recovery.
  {
    const queue = [{ class_id: 'class-1', date: '2026-12-05', rows: [row('b', 's2')], deleteStudentIds: [] }];
    const ctx = makeContext({ queue, manualOffline: true });
    await ctx.sandbox.runFlush();
    assert(ctx.calls.fetch.length === 0, 'manual offline mode attempted a network request');
  }

  // A POST-only attendance packet is verified from its minimal representation, without a second GET.
  {
    const attendanceRow = row('c', 's3');
    const queue = [{ class_id: 'class-1', date: '2026-12-05', rows: [attendanceRow], deleteStudentIds: [] }];
    const ctx = makeContext({
      queue,
      cacheAttendance: [{ ...attendanceRow, _offline: true }],
      fetch: async (url, init) => {
        ctx.calls.fetch.push({ url: String(url), init });
        return { ok: true, status: 201, text: async () => JSON.stringify([attendanceRow]) };
      }
    });
    const result = await ctx.sandbox.runFlush();
    assert(result.ok && result.count === 1, 'verified attendance POST was not accepted');
    assert(ctx.calls.fetch.length === 1, 'POST-only attendance performed an unnecessary follow-up GET');
    assert(ctx.calls.fetch[0].init.method === 'POST', 'attendance did not use POST');
    assert(String(ctx.calls.fetch[0].url).includes('select=id,student_id,class_id,date,status'), 'attendance representation was not column-limited');
    assert(String(ctx.calls.fetch[0].init.headers.Prefer).includes('return=representation'), 'attendance POST did not request a verifiable minimal representation');
    assert(ctx.calls.success === 1, 'successful attendance write did not mark server recovery');
    assert(JSON.parse(ctx.values.get('dastyar_pending_attendance_v1')).length === 0, 'successful attendance packet remained in the queue');
  }

  // A quota response retains the failed packet and every later packet, then enters local-only mode.
  {
    const queue = [
      { class_id: 'class-1', date: '2026-12-05', rows: [row('d', 's4')], deleteStudentIds: [] },
      { class_id: 'class-1', date: '2026-12-05', rows: [row('e', 's5')], deleteStudentIds: [] }
    ];
    const ctx = makeContext({
      queue,
      fetch: async (url, init) => {
        ctx.calls.fetch.push({ url: String(url), init });
        return { ok: false, status: 402, text: async () => 'egress quota exceeded' };
      }
    });
    await ctx.sandbox.runFlush();
    const retained = JSON.parse(ctx.values.get('dastyar_pending_attendance_v1'));
    assert(ctx.calls.fetch.length === 1, 'attendance continued issuing requests after a quota response');
    assert(retained.length === 2, 'quota response discarded one or more attendance packets');
    assert(ctx.values.get('dastyar_server_restricted_v1') === '1', 'quota response did not persist restricted state');
    assert(ctx.calls.localOnly === 1, 'quota response did not activate local-only mode');
    assert(ctx.calls.success === 0, 'partial success incorrectly cleared quota restriction');
  }

  // Delete verification is limited to the affected student IDs, not the whole class/date.
  {
    const queue = [{ class_id: 'class-1', date: '2026-12-05', rows: [], deleteStudentIds: ['s6', 's7'] }];
    const ctx = makeContext({
      queue,
      fetch: async (url, init) => {
        ctx.calls.fetch.push({ url: String(url), init });
        if (init.method === 'DELETE') return { ok: true, status: 204, text: async () => '' };
        return { ok: true, status: 200, text: async () => '[]' };
      }
    });
    const result = await ctx.sandbox.runFlush();
    assert(result.ok, 'verified attendance deletion was not accepted');
    assert(ctx.calls.fetch.length === 2, 'delete verification request count changed unexpectedly');
    assert(ctx.calls.fetch[1].url.includes('student_id='), 'delete verification was not scoped to student IDs');
    assert(ctx.calls.fetch[1].url.includes('in.'), 'delete verification did not use an ID filter');
  }

  // Concurrent callers share one in-flight flush and cannot duplicate the same POST.
  {
    const attendanceRow = row('f', 's8');
    const queue = [{ class_id: 'class-1', date: '2026-12-05', rows: [attendanceRow], deleteStudentIds: [] }];
    let release;
    const ctx = makeContext({
      queue,
      fetch: (url, init) => {
        ctx.calls.fetch.push({ url: String(url), init });
        return new Promise(resolve => { release = () => resolve({ ok: true, status: 201, text: async () => JSON.stringify([attendanceRow]) }); });
      }
    });
    const first = ctx.sandbox.runFlush();
    const second = ctx.sandbox.runFlush();
    await Promise.resolve();
    assert(ctx.calls.fetch.length === 1, 'concurrent attendance flushes sent duplicate requests');
    release();
    const results = await Promise.all([first, second]);
    assert(results.every(x => x.ok) && ctx.calls.fetch.length === 1, 'single-flight attendance flush did not complete cleanly');
  }

  console.log('Queue recovery and attendance egress tests passed (6 scenarios).');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
