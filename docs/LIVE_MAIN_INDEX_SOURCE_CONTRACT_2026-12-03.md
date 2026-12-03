# Live main PWA source contract — 2026-12-03

## Purpose and authority

This document pins the source that the standby must match. The authoritative application source is `main:index.html`, blob SHA `99ac638f11e4374c8ea9a0fbdbc8ead34cd14b70` (1,668,898 bytes), read directly from GitHub during this read-only audit.

The experiment branch copy of `index.html` has blob SHA `473ff562b65e557026d960d6fe97b3ce436c5d38` and is **not byte-identical** to the main source. The branch copy must not be used as the authority for API compatibility. No attempt was made to overwrite either copy.

The connected primary Supabase project remains the system of record. Worker/D1 implementation must adapt to the exact live main PWA and primary schema/behavior. Do not change the live PWA or primary Supabase merely to fit the standby.

## Source-derived API surface

Static extraction from the authoritative main file found:

### Direct PostgREST table resources (19)

- `sa_activities`
- `sa_attendance`
- `sa_class_homework`
- `sa_class_homework_feedback`
- `sa_classes`
- `sa_competencies`
- `sa_discipline`
- `sa_documents`
- `sa_evaluations`
- `sa_finance`
- `sa_homework_feedback`
- `sa_homework_tasks`
- `sa_messages`
- `sa_parent_contacts`
- `sa_scores`
- `sa_student_guidance`
- `sa_students`
- `sa_users`
- `sa_weekly_schedules`

Important: `sa_parent_contacts` is referenced by the PWA but was reported absent from the live public schema in the read-only Supabase audit. This mismatch remains unresolved. Do not invent a D1-only substitute or create a production table without a separately approved source-schema decision.

### RPC functions called by main (10)

- `get_parent_portal_package_mode`
- `get_teacher_parent_link_permission`
- `issue_sa_student_photo_token`
- `publish_parent_portal_package`
- `refresh_parent_portal_package`
- `sa_achievements_save`
- `sa_birthday_reminders_dismiss`
- `sa_birthday_reminders_list`
- `set_parent_portal_access`
- `set_teacher_parent_link_permission`

The standby must match exact arguments, return shapes, authorization, side effects, and error behavior. Legacy username/password arguments must not be copied blindly into a new public Worker API or logged. Until a secure equivalent is proven, these RPC routes remain fail-closed.

### Edge Functions called by main (3)

- `student-photos`
- `teacher-shared-inbox`
- `award-certificate`

These are raw HTTP `/functions/v1/{name}` calls, not `supabase.functions.invoke`. Their request methods, headers, body formats, token rules, file limits, and response content types are part of the compatibility contract.

### Storage

The main file uses the `teacher-documents` bucket through Supabase Storage SDK and direct object REST URLs. Observed workflows include upload, list/verify, public URL generation, deletion, and public object access. This bucket is not the whole storage surface: the Edge Functions also use `student-photos` and `teacher-shared-inbox`, whose private-object and token behavior must be audited with the corresponding function contracts.

### Realtime

Main subscribes on channel `dastyar-school-dashboard-live-counters` to Postgres changes (`event: '*'`, schema `public`) for:

- `sa_documents`
- `sa_activities`
- `sa_evaluations`
- `sa_discipline`
- `sa_attendance`
- `sa_scores`
- `sa_competencies`
- `sa_finance`
- `sa_student_guidance`
- `sa_students`
- `sa_classes`
- `sa_achievements`
- `sa_messages`
- `sa_homework_tasks`
- `sa_homework_feedback`
- `sa_class_homework`
- `sa_class_homework_feedback`

The PWA queues dashboard refreshes on these events and reconnects after channel errors/timeouts. The source also has a bounded three-minute visible-dashboard fallback for document counters. A standby replacement must preserve freshness and avoid high-frequency polling that increases D1 or network load.

## Known source-vs-standby differences

- The main and experiment-branch `index.html` blobs differ. Any branch-only static inventory must be regenerated from the pinned main blob before implementation.
- Main uses 19 direct table resources, 10 RPCs, 3 Edge Functions, Storage, and 17 Realtime table subscriptions.
- Existing branch audits describe a broader or earlier source snapshot in places. Their findings remain useful only where revalidated against this pinned main source and current primary metadata.
- `sa_parent_contacts` is a concrete unresolved PWA/schema discrepancy.
- Passing Worker unit tests does not establish API parity or permit routing teacher traffic.

## Safe next steps

1. Pin this main source SHA as the compatibility baseline for all future branch work.
2. Re-extract per-table methods, filters, conflict targets, payload fields, and error expectations from this exact main file.
3. Reconcile all 19 table resources against the live Supabase catalog, including the `sa_parent_contacts` discrepancy.
4. Reconcile all 10 RPCs against live function definitions and permissions; implement only after a secure session bridge and exact semantics are proven.
5. Audit the three Edge Functions and all three Storage buckets, including private token/object lifecycles.
6. Preserve the 17-table Realtime behavior with a measured low-cost standby design.
7. Keep Worker health `api_ready=false` and teacher traffic disabled until complete isolated end-to-end outage, reverse-sync, and failback tests pass.

## Safety record

This work was source inspection only. No `main` or Pages change, no Supabase SQL/schema/policy/data change, no Worker/D1/R2 deployment or production configuration change, and no teacher-traffic switch was performed.
