# Stage 2 — Structured-only replication implementation
Date: 2026-12-04
Branch: `school-failover-release-candidate-20261204`
Validated code commit: `a8636a16b4845612617f13c4fb15ed792321af2e`
Status: **CLOSED — candidate implementation and isolated CI validation passed**
Production status: **NOT INSTALLED / NOT CONNECTED**

## 1. Stage 1 scope enforced

The source outbox, baseline exporter, receiver allowlist, and snapshot fence now use the same 19-table structured-data allowlist:

`profiles`, `sa_achievements`, `sa_activities`, `sa_attendance`, `sa_class_homework`, `sa_class_homework_feedback`, `sa_classes`, `sa_competencies`, `sa_discipline`, `sa_evaluations`, `sa_homework_feedback`, `sa_homework_tasks`, `sa_messages`, `sa_scores`, `sa_student_guidance`, `sa_students`, `sa_users`, `sa_weekly_schedules`, `teacher_entries`.

The following are no longer in the primary-to-standby outbox/baseline/receiver allowlist: `sa_documents`, `sa_shared_inbox_files`, `sa_finance`, `sa_teacher_parent_link_permission`, parent-portal/token tables, and photo-token tables.

## 2. Explicit column projection

A new private PostgreSQL projection function, `school_private.replication_structured_payload(table,row)`, applies a per-table column allowlist. It replaces whole-row JSON serialization for both change events and baseline rows.

Key exclusions:
- `sa_students`: no photo path or phone/contact columns.
- `sa_achievements`: no medal image or certificate path.
- `sa_messages`: no audio URL.
- `sa_users`: directory fields only; no plaintext password, credential hash, salt, token, or session data.
- `profiles`: profile/role display metadata only.
- JSONB homework items and weekly schedule slots are recursively filtered for keys identifying photos, images, certificates, files, storage objects, audio, video, media, attachments, paths, URLs, credentials, or tokens.

The `teacher_entries.id` source is PostgreSQL bigint. The projection converts this identifier to its exact decimal text representation before JSON transport, avoiding JavaScript number precision loss.

## 3. Authentication boundary

The baseline exporter and continuous dispatcher no longer call the separate auth-user mirroring path and no longer read the legacy `sa_users.password` field to derive/send PBKDF2 credentials.

This strictly respects the Stage 1 data boundary. **It also means standby teacher/manager login is not yet available.** Authentication recovery must be designed and approved as a separate security decision before production failover; do not treat the teacher directory rows as login credentials.

## 4. Code areas updated

- `supabase/migrations/20261202150000_school_primary_replication_outbox.sql`: 19-table trigger allowlist and explicit safe projection.
- `supabase/migrations/20261202170000_school_replication_consistent_baseline.sql`: 19-table consistent baseline, same projection and manifest.
- `supabase/migrations/20261203100000_school_replication_snapshot_fence.sql`: writer barrier limited to the approved 19 tables.
- `supabase/functions/replication-baseline/index.ts`: 19-table exporter; no auth credential mirror.
- `supabase/functions/replication-dispatch/index.ts`: continuous row-event dispatcher; no auth credential mirror.
- `cloudflare/worker/src/replication-ingest.js`: receiver accepts only the 19 approved table names and rejects sensitive/media/file/path/url keys, including nested JSON.
- PostgreSQL fixture/assertions and Worker tests: exclusions, nested media filtering, 19-table manifest, and bigint identity behavior.
- `.github/workflows/school-replication-outbox-postgres-tests.yml`: candidate branch included in the test trigger.

## 5. Isolated validation

All three workflows passed for the validated candidate code commit:

| Workflow | Run | Result |
|---|---:|---|
| School replication outbox PostgreSQL tests | 818 | PASS |
| Standby Worker safety tests | 490 | PASS |
| School failover backend safety tests | 1311 | PASS |

The PostgreSQL run first detected a dynamic-SQL table-variable binding defect during development. The query was corrected to bind the table name as a format parameter, and the subsequent PostgreSQL run passed, including baseline snapshot, outbox, redaction, fencing, and private-access assertions.

The Worker suite also passed tests rejecting media/file/path references and preserving bigint IDs as exact text.

## 6. Remaining items outside Stage 2

- Teacher online/offline and last status-change time still need a dedicated minimal presence source, manager-only access, and expiry/heartbeat behavior.
- The separate authentication recovery design is still open; no password or derived credential is included in this structured backup.
- Reverse-sync/failback must be reviewed against this exact 19-table scope before it can be enabled.
- Live PWA integration, production migration, first data baseline, continuous production catch-up, failover rehearsal, and failback rehearsal remain future gates.

## 7. Safety boundary

Stage 2 changed candidate-branch code and isolated test fixtures only.

No Supabase production migration was applied. No live school rows were exported. No D1 baseline was seeded. No Worker deployment, secret/configuration change, R2 setup, PWA change, merge, Pages deployment, DNS change, or traffic shift was performed.

**Stage 2 is closed for candidate scope enforcement and isolated validation. This is not a declaration that the backup is connected or production-ready.**
