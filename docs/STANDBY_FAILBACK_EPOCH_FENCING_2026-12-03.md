# Failback epoch-fencing hardening — 2026-12-03

## Scope and safety

Branch-only change in `cloudflare/worker/src/replication-failback.js` and its tests. No PWA source, production Worker, D1 database, Supabase database, secrets, or teacher sessions were touched. No deployment, migration, promotion, failback, or merge occurred.

## Issue identified

The failback claim query validated the current authority epoch against `school_migration_state`, but its queue-selection query did not constrain selected `backup_to_primary` journal rows to that same epoch. If stale pending events from an earlier epoch were present, the claim endpoint could lease them even though the Supabase applier rejects events whose epoch differs from the active failback epoch. That could create a retry loop and prevent a clean failback.

## Correction

The claim operation now requires the requested active epoch in all three places:
- candidate selection from `school_change_journal`;
- the outer lease update;
- the final claimed-event readback.

The authority-state predicate still independently checks `authority_mode='failback'` and the same epoch. A stale-epoch event remains pending and unclaimed; it is not silently discarded or replayed under the wrong authority.

The pending count intentionally remains global. Therefore stale pending events keep completion blocked instead of being ignored. This is fail-closed behavior; it may require a separate reviewed reconciliation procedure if stale events are ever found.

## Regression coverage and CI

Added a regression test that places a pending event from epoch 6 beside the current epoch-7 event. The test verifies that only epoch 7 is leased, the epoch-6 event remains unlocked, and the queue still reports both pending events.

CI for commit `36d3107c879cb0f56c36f73dfa956e26bdfdcf68`:
- Standby Worker safety tests: success.
- School failover Worker contract tests: success.
- PostgreSQL replication outbox tests: success.

## Remaining scope — not implemented yet

This change hardens the existing reverse-sync queue; it does not implement the application CRUD write API. The following remain mandatory before the standby can accept teacher/manager work:
- POST/UPSERT/PATCH/DELETE parsing and Supabase-compatible responses;
- complete role and per-row class authorization;
- atomic row snapshot + revision + journal commit;
- exact conflict-target semantics (`sa_weekly_schedules(class_id,owner)`, `sa_homework_tasks(guidance_id)`);
- conditional update semantics and safe bulk behavior;
- reverse-sync replay tests against real PostgreSQL table schemas, including defaults/generated columns and all table-specific constraints;
- preservation of the existing manager credential-management capability without putting plaintext passwords in D1 or replication journals;
- storage, RPC, Edge Function, and bounded realtime compatibility.

## Release gate

Keep the live PWA, current URL, and Supabase primary unchanged. Do not enable writes, connect teacher traffic, run production migrations, deploy, or promote D1 until the complete CRUD and reverse-sync contract is implemented and independently tested.
