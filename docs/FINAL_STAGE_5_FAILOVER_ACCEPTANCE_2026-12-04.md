# Final Stage 5 — Integrated failover acceptance and safe closure
Date: 2026-12-04
Branch: `school-failover-release-candidate-20261204`
Candidate code head reviewed: `fc93e6f9aab9469d8a4e220f05bc45f2a1eb6aac`
PR: #221 (open, Draft; base `main`)
Decision: **FINAL STAGE REVIEW CLOSED — NO-GO for production activation**

## 1. Scope of this final stage

This is the final acceptance gate for the five-stage school standby/failover workstream requested by the operator. It consolidates the completed candidate implementation and CI evidence, checks the real operational prerequisites, and records a safe stop decision. It does not redefine the earlier repository audit stages 5–10.

A stage is not marked production-ready merely because isolated tests pass. Production acceptance requires a real same-PWA primary/standby exercise, verified data transfer, operational authentication, and a tested authority handoff.

## 2. Current candidate CI evidence

All three required workflows completed successfully on the exact candidate head `fc93e6f9aab9469d8a4e220f05bc45f2a1eb6aac`:

| Workflow | Run number | Run ID | Result |
|---|---:|---:|---|
| Standby Worker safety tests | 498 | `47345176270` | PASS |
| School failover backend safety tests | 1322 | `47345176238` | PASS |
| School replication outbox PostgreSQL tests | 829 | `47345176165` | PASS |

These are isolated CI checks. They do not prove a deployed Worker, populated school D1, real account login, or a working outage/recovery path.

## 3. Integrated acceptance matrix

| Acceptance item | Evidence/state | Final decision |
|---|---|---|
| Candidate Worker/D1 backend and safety tests | Isolated CI green | PASS — candidate only |
| Structured data scope and baseline source logic | Stages 1–3; synthetic fixture only | PARTIAL |
| Real school baseline copied and reconciled into standby D1 | No real baseline transfer; D1 school data remains empty per last verified inventory | BLOCKED |
| Primary outbox/capture and dispatcher | Candidate code exists; migrations/triggers and dispatcher are not installed/active on live Supabase | BLOCKED |
| Existing PWA same-link failover adapter | Current main PWA still uses legacy Supabase REST/login/RPC/Storage/Edge Function/Realtime paths; it is not wired to the Worker session/API contract | BLOCKED |
| Authentication and manager/teacher session recovery | Isolated candidate auth tests pass; no production auth mirror or live PWA bridge | BLOCKED |
| Full RPC parity | 14 live RPCs remain unsupported by the candidate endpoint; fail-closed behavior remains | BLOCKED |
| Storage/file operations | No verified binary baseline, full standby read/write contract, or reverse replication; existing multi-step Edge Function side effects unresolved | BLOCKED |
| Edge Function parity | Three existing production functions have custom auth and side effects; accepted Worker equivalents are incomplete | BLOCKED |
| Realtime/dashboard automatic refresh | Candidate polling invalidation exists but is not integrated into PWA; existing primary Realtime remains active | BLOCKED |
| Reverse sync and failback | No accepted live two-way replay/reconciliation exercise | BLOCKED |
| Rollback and single-writer handoff | No end-to-end operational rehearsal against isolated paired primary/standby using the actual PWA | BLOCKED |

## 4. Why production acceptance cannot be claimed

The existing PWA cannot safely be pointed at the Worker by DNS or a simple endpoint replacement. Its current login sends/retains legacy username/password behavior; the Worker requires its own opaque session. The PWA also calls RPCs, Storage, three Edge Functions, and Realtime directly, while those contracts are not fully replaced. Its offline queue is also bound to the existing Supabase transport and cannot safely be replayed against the Worker without an integrated adapter.

A production baseline is also not present in the school D1, and live source capture is not active. Thus there is no verified data state to promote during an outage.

These are functional and data-integrity blockers, not paperwork items. Skipping them could cause teachers to lose access, fail to save work, or see stale/incomplete manager dashboards.

## 5. Final closure decision

**The final five-stage review is CLOSED as an acceptance assessment. The candidate is NOT ACCEPTED for production failover (NO-GO).**

Completed:
- the scoped candidate implementation and audits from the preceding stages;
- synthetic structured baseline rehearsal;
- authentication/session/role isolation tests;
- final exact-head CI recheck;
- a documented, evidence-based release decision.

Not completed and not claimed:
- production source migration or outbox activation;
- real school data export/import or D1 baseline;
- Worker deployment/configuration change;
- same-PWA failover adapter and live login;
- production RPC/Storage/Edge Function/Realtime parity;
- reverse sync, conflict reconciliation, and failback rehearsal;
- production outage drill or teacher/manager acceptance.

## 6. Protected production boundary

No production change was made during this final stage:
- no changes to `main`, live `index.html`, `sw.js`, GitHub Pages, or the school URL;
- no Supabase production migration, trigger, policy, RPC, Realtime publication, Storage bucket, Edge Function, or school-record change;
- no school D1 data write, Worker deployment, secret/configuration change, R2 operation, DNS change, merge, or traffic shift;
- no live account/password export or teacher session was used.

PR #221 remains open and Draft. The candidate is retained for further controlled implementation and review; it must not be merged or promoted as a production-ready failover system based only on the green CI.

## 7. Exact next work before any production approval

1. Build the internal failover/auth transport adapter into the existing PWA while keeping the same URL and normal Supabase-primary behavior.
2. Complete and test all required RPC, Storage, Edge Function, and Realtime/dashboard contracts, or explicitly defer each workflow with safe user-visible behavior.
3. Reconcile source schema/trigger parity and exact numeric/type semantics.
4. In a disposable isolated pair, execute a non-empty baseline transfer, verify per-table row counts and canonical hashes, then run continuous catch-up and outage/recovery tests.
5. Exercise reverse journal replay, conflict resolution, monotonically increasing authority epochs, single-writer fencing, and rollback.
6. Only after independent review and a separate explicit operator approval, schedule production migration/deployment and same-link canary steps.

**Final status: review closed; production failover not ready and remains safely disabled.**
