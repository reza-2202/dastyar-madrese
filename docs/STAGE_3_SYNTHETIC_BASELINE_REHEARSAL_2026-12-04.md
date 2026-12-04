# Stage 3 — Synthetic structured baseline rehearsal
Date: 2026-12-04
Branch: `school-failover-release-candidate-20261204`
Validated candidate commit: `874aff56852ca241447ea3c6c533af765e43bdd9`
Status: **CLOSED — isolated source snapshot and receiver-contract validation passed**
Production status: **NO LIVE DATA EXPORTED / NO BASELINE INSTALLED**

## 1. Purpose

Exercise the initial structured-data snapshot path with synthetic school records, confirm the approved 19-table manifest, and verify that the source snapshot contains useful school records while excluding media, files, credentials, and storage references.

This is a test-only rehearsal. It does not read or copy the real school's records.

## 2. Synthetic fixture

The isolated PostgreSQL fixture now creates representative records for the approved school data categories:
- classes and student directory
- attendance and discipline
- ongoing evaluations and scores
- class and individual homework, feedback
- weekly schedules
- text messages/notices
- achievements and activities
- competencies and student guidance
- teacher directory/profile metadata
- teacher operational entries

The source snapshot assertions verify **19 manifest tables and 20 synthetic rows** (the teacher directory has two fixture rows). They check concrete values in attendance, discipline, evaluations, homework, weekly schedule, messages, achievements, students and teacher entries.

## 3. Exclusion tests

The fixture deliberately includes fake sensitive references:
- student photo path
- nested homework file path
- weekly schedule file URL
- message audio URL
- achievement medal image URL
- a teacher password value

Assertions confirm these values do not appear in the baseline projection. Textual homework instructions, schedule subjects, message body, achievement title, and school-record values remain available.

The teacher-entry bigint identity is also checked in its exact decimal text form.

## 4. Snapshot integrity and isolation

The PostgreSQL assertions run the actual candidate migrations against an isolated PostgreSQL service and verify:
- one statement-consistent source snapshot and its start watermark
- exact 19-table manifest and expected row counts
- row revision preservation
- credential and nested-token redaction
- snapshot read permissions restricted from anon/authenticated roles
- cleanup of temporary source snapshot rows after finish
- snapshot writer fencing/concurrency checks

The receiver's Worker suite validates signed baseline envelopes, manifest completeness, table allowlisting, chunk input validation, sensitive-row rejection, exact watermark proof requirements, reconciliation conflicts, and the rule that baseline completion does **not** enable teacher/API traffic.

## 5. CI evidence

All three workflows passed for candidate commit `874aff56852ca241447ea3c6c533af765e43bdd9`:

| Workflow | Run | Result |
|---|---:|---|
| School replication outbox PostgreSQL tests | 825 | PASS |
| Standby Worker safety tests | 496 | PASS |
| School failover backend safety tests | 1318 | PASS |

The PostgreSQL workflow applied the candidate migrations only to its temporary GitHub Actions PostgreSQL/SQLite fixtures. The Worker and backend test suites ran as isolated CI tests.

## 6. What this stage proves — and does not prove

Proved:
- the candidate source snapshot can be created and read in the isolated PostgreSQL fixture;
- the synthetic structured school records are projected into the approved 19-table manifest;
- sensitive/media/file references are excluded in the tested projections;
- the receiver contract and safety gates pass their isolated test suites.

Not proved:
- a real production baseline has been exported or copied to the school D1;
- the production Worker is deployed with this exact candidate code;
- continuous outbox catch-up is connected to the real source;
- manager/teacher login during primary outage is ready;
- the live PWA has switched to the standby;
- reverse sync, failover, or failback is operational.

The Worker receiver test suite includes a complete **empty** baseline-manifest test and separate chunk validation tests; this stage does not claim a full non-empty PostgreSQL-to-live-D1 end-to-end transfer.

## 7. Safety boundary

Only candidate branch code and synthetic CI fixtures were changed.

No Supabase production migration was applied. No live school data was read for export, copied, modified, or deleted. No D1 production rows were seeded. No Worker deployment, secret/configuration change, R2 setup, PWA change, merge, Pages deployment, DNS change, or traffic shift was performed.

**Stage 3 is closed for synthetic source-baseline rehearsal and isolated receiver-contract validation. It is not a production backup or connection-ready declaration.**
