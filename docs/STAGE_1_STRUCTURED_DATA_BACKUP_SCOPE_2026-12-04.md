# Stage 1 — Structured school-data backup scope
Date: 2026-12-04
Branch: `school-failover-release-candidate-20261204`
Status: **CLOSED — scope defined; implementation not activated**
Authority: candidate-branch documentation only. This document does not authorize production migrations, exports, replication, deployment, or traffic changes.

## 1. Purpose

Define exactly which structured school records may be included in the future Supabase-primary to D1-standby backup for the teacher/manager school PWA. The standby is intended for operational recovery while preserving the existing school URL and primary-first behavior.

The backup is **structured-data-only**. It is not a file, media, or full Supabase Storage backup.

## 2. Included operational records

The following existing tables are in-scope, subject to the column-level exclusions below:

| Table | Purpose |
|---|---|
| `sa_classes` | Class identity, grade/section, assigned teacher |
| `sa_students` | Student identity and class membership; birth date retained for birthday reminders |
| `sa_users` | Teacher/manager directory and class/role mapping only; never credentials |
| `profiles` | Profile identity/role metadata only, after identity mapping and authorization review |
| `sa_attendance` | Attendance, absence, lateness/status history and approval metadata |
| `sa_discipline` | Discipline records, notices, decisions, feedback and invitation metadata |
| `sa_evaluations` | Ongoing educational evaluations and dated subject results |
| `sa_scores` | Student subject scores |
| `sa_activities` | Classwork, oral questioning, quizzes, activity results and notes |
| `sa_competencies` | Student competency names and levels |
| `sa_class_homework` | Class-wide assignments, items, due dates and active/archive state |
| `sa_class_homework_feedback` | Per-student homework completion status and teacher comments |
| `sa_homework_tasks` | Student-specific assignments, guidance, status and completion history |
| `sa_homework_feedback` | Per-student task status, comments and next steps |
| `sa_student_guidance` | Textual educational guidance and associated homework/history |
| `sa_weekly_schedules` | Weekly class schedule, owners and lesson slots |
| `sa_achievements` | Structured commendation/achievement text and decision history only |
| `sa_messages` | Text announcements/messages, recipients, class scope and read state; no audio |
| `teacher_entries` | Teacher-submitted operational entries and their text details |

These records support attendance, discipline, evaluations, exams/quizzes, homework, weekly schedules, student files/report-card calculations, commendations, text announcements, and teacher activity history.

## 3. Column-level exclusions and minimization

Table inclusion does not mean copying every column.

- `sa_users`: allow only `id, username, full_name, role, class_ids, created_at`. **Never replicate `password` or any credential, hash, token, session, or secret.** This directory projection is not an authentication/session replication design.
- `profiles`: allow only `id, full_name, role, class_name, created_at`, after confirming its relationship to `sa_users`; do not treat profile role text as an authorization authority.
- `sa_students`: retain student identity, class, father name and birth date needed for school records and birthday reminders. Exclude `photo_path`; exclude phone/contact fields and other unrelated personal fields unless separately approved as necessary.
- `sa_achievements`: exclude `medal_image_url`, `certificate_path`, image URLs, and all certificate/file references. Keep text, award type/level and decision metadata only.
- `sa_messages`: exclude `audio_url` and all media/file references. Keep text-only message content, recipient/class routing metadata and read state.
- Any JSON/JSONB payload must be recursively inspected and filtered for file paths, URLs to stored media, base64/binary content, audio/video, tokens, credentials and secrets. A table allowlist alone is not sufficient.
- No raw authentication material, service-role key, API key, password, bearer token, session token, signed URL or short-lived access token may enter the backup.

## 4. Explicit exclusions

The following tables and data are outside this backup scope:

- `sa_documents` — uploaded documents and file references.
- `sa_shared_inbox_files` — teacher-uploaded files and their file metadata.
- `sa_shared_inbox_tokens`, `sa_shared_inbox_bootstrap` — file-sharing access tokens/bootstrap.
- `sa_student_photo_tokens` — photo access tokens.
- `sa_parent_portal_packages` and `sa_teacher_parent_link_permission` — parent-portal packages/tokens and parent-link settings; this is the teachers-only school deployment.
- All Supabase Storage objects/buckets, photos, Word/PDF attachments, certificate images, teacher uploads, audio, video, and other binary objects.
- `sa_finance` is not included in this defined scope. Add it only after the user explicitly confirms that financial records are required and exact numeric precision/authorization semantics are proven.
- No generic database dump or blanket replication of every `sa_%` table is permitted.

No R2 bucket or binary-storage replication is required for this design.

## 5. Teacher online/offline status

The inspected live public tables do not currently expose a dedicated teacher-presence/last-online record. `sa_users` is a directory table, not a presence source.

Requirement for a later implementation stage: add a minimal, purpose-built presence record containing teacher identity, online/offline state and last status-change/heartbeat timestamp. It must be visible to the manager only, must not store session tokens, and must use expiry/heartbeat semantics so a crashed browser does not leave a teacher permanently marked online. Do not claim this requirement is already backed up until its source and authorization are implemented and tested.

## 6. Important dependencies and open implementation checks

- `sa_student_guidance` has a live synchronization trigger relationship with homework/guidance workflows; preserve and test that behavior before enabling replication.
- `sa_achievements` contains both structured award text and certificate-file references; only the structured fields are in scope.
- `sa_messages` contains both text and audio-related fields; only text messages are in scope. Read-state and recipient/class visibility parity must be proven.
- `teacher_entries` uses a bigint identity rather than a text/UUID id. Replication code must preserve the exact source identity without assuming UUID or string-only semantics.
- `sa_users` contains a legacy plaintext `password` column. A recursive key-name scrubber is not a sufficient guarantee by itself; the future exporter must use an explicit safe projection and prove no password value is serialized.
- `profiles` and `sa_users` may overlap. Do not duplicate identities or infer permissions until their mapping is verified.
- Report cards are calculated from the included educational records; verify every source and calculation used by the live report-card workflow before declaring report-card parity complete.
- Birthday reminders can be regenerated from the retained student birth date and the app's Jalali-date rules; do not replicate reminder image/file content.

## 7. Required validation before implementation

1. Reconcile this allowlist with every live PWA read/write path and report-card calculation.
2. Confirm every included table's primary key, foreign keys, delete semantics, trigger dependencies, and row-level authorization.
3. Build explicit per-table column projections and nested-JSON filters; do not use whole-row `to_jsonb(row)` as the final payload contract.
4. Prove excluded tables and excluded columns never appear in baseline output or outbox events, including nested JSON values.
5. Verify teacher online/offline status source and manager-only visibility before counting it as covered.
6. Keep financial records excluded unless explicitly added by the user.
7. Run tests only on isolated candidate fixtures first; compare counts and canonical hashes without exporting production rows until a separately approved and recoverable baseline plan exists.

## 8. Stage closure and boundary

**Stage 1 scope definition is CLOSED.** The defined allowlist, exclusions, column-minimization rules and unresolved dependencies above are the contract for subsequent candidate work.

This closure does **not** mean the backup is built, seeded, connected, or production-ready. No production migration, data export, outbox activation, baseline transfer, Worker/D1 configuration, PWA change, deployment, merge, DNS/Pages change, failover, reverse sync, or failback is authorized or performed by this stage.

The current broad outbox/baseline migrations must not be applied as-is. The next implementation stage must revise their table lists and payload construction to conform to this document and validate them in isolation first.
