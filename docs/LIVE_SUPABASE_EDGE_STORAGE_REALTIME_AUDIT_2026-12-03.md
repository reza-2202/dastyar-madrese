# Live Supabase Edge Functions, Storage and Realtime audit — 2026-12-03

## Scope and safety

Read-only inspection of the connected primary project `ulaxykeiusmihfvuxnxy`, the authoritative `main:index.html`, and the currently deployed Edge Function source. This is a compatibility specification for the standby Worker. The primary Supabase project remains the system of record.

No SQL writes, migrations, data changes, policy changes, Edge Function deployments, Storage changes, Worker deployments, Pages changes, or teacher-traffic changes were performed.

## Live database snapshot

The live public schema currently lists 27 tables. All listed public tables have RLS enabled. The main PWA's direct `.from()` usage includes 19 names, but one is absent from the live schema:

- Present among the PWA direct resources: 18
- PWA references but live table is absent: `sa_parent_contacts`
- Additional live tables supporting internal features include `sa_parent_portal_packages`, `sa_shared_inbox_tokens`, `sa_shared_inbox_bootstrap`, `sa_shared_inbox_files`, `sa_student_photo_tokens`, `sa_teacher_parent_link_permission`, `sa_achievements`, and the platform/profile tables `profiles`, `teacher_entries`.

The exact public table list returned by the connected project is:

`profiles`, `teacher_entries`, `sa_users`, `sa_classes`, `sa_students`, `sa_attendance`, `sa_scores`, `sa_competencies`, `sa_activities`, `sa_evaluations`, `sa_documents`, `sa_messages`, `sa_discipline`, `sa_finance`, `sa_parent_portal_packages`, `sa_weekly_schedules`, `sa_shared_inbox_tokens`, `sa_shared_inbox_bootstrap`, `sa_shared_inbox_files`, `sa_student_photo_tokens`, `sa_teacher_parent_link_permission`, `sa_achievements`, `sa_student_guidance`, `sa_homework_tasks`, `sa_homework_feedback`, `sa_class_homework`, `sa_class_homework_feedback`.

There are 37 public RLS policies. The only non-internal public trigger found is `sa_student_guidance_homework_sync` on `sa_student_guidance`, invoking `public.sa_sync_homework_task_from_guidance()`. This trigger is part of the live behavior and must be reproduced transactionally in the standby; an asynchronous best-effort copy is not equivalent.

### Realtime publication

The primary `supabase_realtime` publication contains 18 public tables:

`teacher_entries`, `sa_classes`, `sa_students`, `sa_attendance`, `sa_scores`, `sa_competencies`, `sa_activities`, `sa_evaluations`, `sa_documents`, `sa_messages`, `sa_discipline`, `sa_finance`, `sa_achievements`, `sa_student_guidance`, `sa_homework_tasks`, `sa_homework_feedback`, `sa_class_homework`, `sa_class_homework_feedback`.

The main PWA subscribes to 17 tables for dashboard refresh. Those 17 are included in the live publication; `teacher_entries` is an additional publication table. The standby must preserve the PWA's 17-table invalidation behavior and the immediate manager/teacher dashboard refresh expectations. It must not replace push-like change delivery with frequent polling.

## Deployed Edge Function contracts

All three functions are currently ACTIVE with `verify_jwt=false`. They implement their own authorization. The standby must preserve the exact payloads, custom token checks, role/class authorization, status codes, and file operations; merely forwarding the publishable key is not authentication.

### `student-photos` — deployed version 4

- Accepts POST and OPTIONS only; CORS origin is restricted to `https://reza-2202.github.io`.
- Uses a custom photo session token stored in `sa_student_photo_tokens`; token must be at least 48 characters and unexpired. Last-used timestamp is updated.
- Admin/manager can access any class; teacher access is restricted to the token's class_ids.
- Multipart upload fields: `token`, `student_id`, `file`.
- Upload accepts JPEG only, non-empty, maximum 256 KiB; checks JPEG magic bytes.
- Stores objects in private `student-photos` at `students/{student_id}/{random-uuid}.jpg`, updates `sa_students.photo_path`, removes the previous object after a successful update, and returns a signed URL valid for 86,400 seconds.
- JSON action `list` returns signed URLs (24-hour expiry) for at most 1,500 rows; teachers are filtered by class_ids.
- JSON action `delete` removes the object and clears `photo_path`, after class-scope authorization.
- Unknown actions return 400; invalid token 401; missing student 404; unauthorized class 403.

### `teacher-shared-inbox` — deployed version 6

- Accepts POST and OPTIONS only; custom CORS is tied to `https://reza-2202.github.io`.
- Uses a 32-byte random opaque token (hex string); only SHA-256 token hashes are stored in `sa_shared_inbox_tokens`. Active token lookup updates last-used timestamp.
- JSON `bootstrap` consumes a one-time bootstrap code through internal RPC `consume_sa_shared_inbox_bootstrap`, returning a manager token.
- JSON `create_teacher_token` is manager-only and uses internal RPC `rotate_sa_shared_inbox_teacher_token`; it binds username, teacher name, class IDs and class names.
- Multipart upload requires a teacher token. Fields include `token`, `file`, optional `title`, and `source`.
- Allowed file types: PDF, DOC, DOCX, JPEG, PNG, WebP. Maximum 15 MiB. Object path is `{token_id}/{random-uuid}.{extension}`; upload uses `upsert:false`.
- Metadata is inserted into `sa_shared_inbox_files`; if insertion fails, uploaded object is removed.
- JSON `list` returns up to 150 newest non-deleted files. Teachers see only their own username's files. Signed URLs expire after 300 seconds.
- Manager-only `set_status` permits `opened`, `printed`, `received`; manager-only `delete` removes the object and marks metadata status `deleted`.
- This function depends on the internal token/bootstrap tables and two internal RPCs, beyond the ten PWA RPCs in the direct inventory.

### `award-certificate` — deployed version 4

- Accepts POST and OPTIONS only; CORS allows all origins.
- Authenticates legacy `username` and `password` by calling `sa_achievements_auth`; this credential-based behavior must be replaced only by a proven secure Worker session bridge, not by accepting caller-supplied identity.
- Valid actions: `save`, `share`, `delete-student`, `delete-award-file`; all require username, password and id.
- `save`: admin-only; requires an approved achievement; accepts base64 PNG up to the configured encoded-length bound; stores `awards/{achievement_id}.png` in private `teacher-shared-inbox` with upsert, then writes `certificate_path` and `updated_at` on `sa_achievements`.
- `share`: requires approved achievement and either admin or the teacher assigned to the achievement's class; downloads the private PNG and returns `image/png`, attachment disposition, `private, no-store`.
- `delete-student`: admin or assigned teacher; deletes the student's achievement rows and corresponding award PNG objects.
- `delete-award-file`: admin-only; removes `awards/{id}.png` from `teacher-shared-inbox`.
- This function shares the private teacher inbox bucket with the separate shared-inbox feature. The standby must not assume award PNGs live in a public awards bucket.

## Live Storage bucket contract

| Bucket | Public | Max size | MIME allow-list |
|---|---:|---:|---|
| `teacher-documents` | yes | 15 MiB | PDF, DOC, DOCX, JPEG, PNG, WebP, MP4 |
| `student-photos` | no | 256 KiB | JPEG |
| `teacher-shared-inbox` | no | 15 MiB | PDF, DOC, DOCX, JPEG, PNG, WebP |

The main PWA directly uploads and verifies objects in `teacher-documents`. The Edge Functions use private buckets `student-photos` and `teacher-shared-inbox`; award certificate PNGs are also stored in `teacher-shared-inbox`. Preserve privacy, path ownership, token expiry, MIME/size limits, signed URL expiry and delete behavior.

## Compatibility blockers for standby

1. The standby currently reports `api_ready=false` and `teacher_traffic_enabled=false`. This is correct and must remain so.
2. Edge Function compatibility is not implemented. Do not route these paths through generic PostgREST or a generic unrestricted proxy.
3. The PWA's ten RPCs are not the complete database-function dependency surface: shared inbox uses `consume_sa_shared_inbox_bootstrap` and `rotate_sa_shared_inbox_teacher_token`; award-certificate uses `sa_achievements_auth`.
4. The PWA's direct `sa_parent_contacts` reference is not present in the current live public schema. Resolve against exact live source and migrations before enabling it.
5. The live homework trigger must be transactionally preserved.
6. Realtime replacement must cover all 17 PWA-subscribed tables and preserve manager/teacher visibility and refresh behavior.
7. Storage compatibility requires all three buckets and their distinct privacy, MIME, size and token rules.

## Verification boundary

This audit is based on live catalog reads, the three currently deployed Edge Function source bundles, current bucket metadata, and the pinned main PWA source. It is not proof of standby parity. No live behavior was changed and no teacher traffic was enabled.


## Parent-contact discrepancy and migration boundary

The standby repository has a D1-only typed relation for `sa_parent_contacts` in `cloudflare/d1/migrations/0011_school_parent_contacts_exact_pwa_shape.sql`. That migration explicitly records that the source relation was absent from the live Supabase inventory and keeps the D1 API registry entry disabled. This is a local backup model only; it is not evidence that the source table exists, and it must not be replayed into Supabase or treated as a valid reverse-sync target.

The current connected Supabase migration history ends at `20261128111602_enable_realtime_classwide_homework_tables`. The later replication-related SQL files present in the GitHub repository are not listed as applied migrations in the live project. This audit did not apply any of them. Treat GitHub migration files and the live migration ledger as separate facts; only the connected live catalog and migration ledger establish current production state.
