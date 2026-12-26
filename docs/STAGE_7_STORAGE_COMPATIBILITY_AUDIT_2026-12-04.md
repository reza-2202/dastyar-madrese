# Stage 7 — Storage and file compatibility audit

Date: 2026-12-04
Branch: `school-failover-release-candidate-20261204`
PR: #221 (Draft; base `main`)
Scope: read-only audit of live Supabase Storage configuration, object metadata, policies, PWA call sites, Edge Functions, and candidate Worker replication routes. No file contents were downloaded and no Storage mutations were performed.

## Result

**Stage 7 audit is closed; Storage compatibility acceptance is BLOCKED.** The current PWA uses three Supabase buckets and three Edge Functions with Storage dependencies. The candidate Worker has a signed, hash-verified inbound replication mechanism to R2 plus a D1 manifest, but replication is disabled, no baseline is complete, the normal `/storage/*` API remains HTTP 501, and no standby read/download or reverse-sync path is implemented.

This report closes the audit only. It does not declare Storage ready for failover.

## Live Storage inventory (metadata only)

| Bucket | Visibility | Per-object limit | Allowed MIME types | Objects | Aggregate bytes |
|---|---|---:|---|---:|---:|
| `teacher-documents` | Public | 15 MiB | PDF, DOC, DOCX, JPEG, PNG, WebP, MP4 | 10 | 801,929 |
| `student-photos` | Private | 256 KiB | JPEG | 55 | 304,574 |
| `teacher-shared-inbox` | Private | 15 MiB | PDF, DOC, DOCX, JPEG, PNG, WebP | 5 | 7,267,099 |
| **Total** | | | | **70** | **8,373,602** |

The inventory was derived from `storage.buckets` and aggregate `storage.objects` metadata only. Object names and file bodies were not exposed in this report.

## Security finding — teacher-documents

The live `teacher-documents` bucket is public. In addition, the live `storage.objects` policies include policies granted to `public` for all four operations:
- SELECT: any public caller can read/list objects in this bucket.
- INSERT: any public caller can upload objects into this bucket.
- UPDATE: any public caller can overwrite/update objects in this bucket.
- DELETE: any public caller can delete objects in this bucket.

Each predicate checks only `bucket_id = 'teacher-documents'`; there is no per-user, teacher, class, or manager scope. Additional duplicate policies exist for `anon` and `authenticated` on SELECT, INSERT and DELETE. Because the PWA uses the public API key for direct Storage requests, these broad policies are materially relevant to the client.

**Severity: critical security exposure to review.** This may permit unauthenticated access, upload, overwrite, and deletion of teacher-document objects. No policy was changed because this is the live school project and changing it could break existing teacher uploads, file sharing, deletion, or voice workflows. The safe remediation is a separately tested authenticated Storage gateway/Edge Function or a carefully staged policy migration that reproduces manager/teacher and class/file ownership rules. Do not simply remove the public policies without first moving and testing every dependent PWA workflow.

## Bucket and workflow contracts

### 1. teacher-documents
- PWA uses direct Storage REST upload, public URL construction, list-after-upload verification, and remove.
- Document upload helper rejects offline use, retries selected transient HTTP failures up to three times, and verifies the uploaded filename with Storage list.
- Teacher-document delete requires online access and uses Storage remove.
- Voice messages and urgent audio are also uploaded to this bucket and then referenced from `sa_messages`.
- **MIME mismatch:** voice recording code creates a `audio/webm` (or browser-selected audio) Blob, but the live bucket allowlist does not include audio MIME types. This upload may be rejected by Storage. It was not tested by sending a file because this audit is read-only.
- Public URLs and public bucket access are relied upon by existing message/document rendering; replacing them with private signed URLs requires coordinated URL refresh and authorization work.

### 2. student-photos
- Private bucket, JPEG-only, 256 KiB object limit.
- PWA stores a local JPEG data URL in localStorage when offline or when upload fails; a later server refresh can migrate eligible local photos.
- Online upload/delete/list is routed through the `student-photos` Edge Function, not direct public bucket operations.
- The function authenticates a short-lived photo token, checks the student's class scope, stores randomized object paths, updates `sa_students.photo_path`, deletes the old object after replacement, and returns signed URLs with a 24-hour lifetime.
- `verify_jwt=false` is configured, so the function's own token validation is the actual authorization boundary. Its token issuance currently depends on the legacy `issue_sa_student_photo_token` RPC reviewed in Stage 6.
- Local photo persistence is not the same as a replicated standby queue; there is no proven replay path from the current localStorage map into a standby object store.

### 3. teacher-shared-inbox
- Private bucket, 15 MiB limit, PDF/Word/image allowlist.
- The `teacher-shared-inbox` Edge Function uses manager/teacher bearer-like application tokens, scoped listing, short-lived signed URLs (5 minutes), manager-only status/delete actions, and a private upload path.
- The `award-certificate` Edge Function uses the same bucket for award PNGs; it performs manager/teacher authorization, saves certificate paths, downloads certificates, and deletes files during cleanup.
- Both functions use service-role Storage access, so their own token/role/class checks must be preserved in any standby replacement. Both have `verify_jwt=false`; application-level checks are security-critical.
- PWA and Edge Function dependencies include related RPCs, private tables, and certificate metadata. A generic bucket mirror alone would not reproduce these workflows.

## Candidate Worker / R2 findings

- Candidate source: `cloudflare/worker/src/storage-replication.js`.
- It accepts only the three known bucket names and validates object paths, UUID event/baseline IDs, revisions, authority epoch, MIME type, per-bucket byte limits, HMAC signature, and SHA-256 body hash.
- It fences writes to standby authority/epoch/source, rejects stale revisions and same-revision conflicts, supports idempotent repeats, stores bytes in the configured R2 binding, and writes a D1 object manifest.
- Baseline completion verifies object count, R2 metadata/hash/size and canonical manifest hash before setting `storage_complete=1`.
- Worker routes `/replication/storage/put`, `/replication/storage/delete`, and `/replication/storage/complete` are guarded by `STORAGE_REPLICATION_ENABLED === "true"`.
- The Worker `/storage/*` API is not implemented and returns HTTP 501. Replication ingest is not a user-facing upload/download API.
- Health/readiness explicitly reports `binary_storage_deferred=true`, `storage_change_sync_ready=false`, and `storage_complete=false` until a verified baseline is complete.
- No live Storage event capture, baseline export/upload, continuous change stream, user-facing standby object reads, or reverse replication/failback was verified. The school D1 remains without school file metadata/baseline; R2 object parity has not been demonstrated.

## Offline and lifecycle gaps

1. Student photos have a localStorage fallback and a best-effort migration path, but no proven durable standby replication/replay contract.
2. School document upload and deletion explicitly require connectivity; no complete offline binary upload/delete queue was verified.
3. Voice recording uses a generic Storage upload fallback that can return a local data URL on offline failure, but the caller proceeds to construct a public URL from the object path and insert the message. There is no verified replay mechanism for that binary object/message pair.
4. Storage object deletion and relational metadata deletion are separate operations in multiple workflows. Standby must preserve ordering, tombstones, retry/idempotency and cleanup semantics to avoid orphaned files or broken records.
5. Signed URLs expire (24 hours for student photos; 5 minutes for shared inbox), so URLs cannot be copied as durable mirrored metadata. The standby must regenerate them after authorization checks.

## Safety decision

- Do not enable `STORAGE_REPLICATION_ENABLED`.
- Do not mark `storage_complete` or `storage_change_sync_ready` true.
- Do not expose R2 objects or add a generic `/storage/*` route without session, bucket, object-path, role and class authorization.
- Do not alter live bucket visibility, MIME allowlists, RLS policies, files, Edge Functions, Supabase tables, Worker settings, D1 or R2.
- Do not migrate, delete, rename or rewrite any of the 70 live objects.
- No file contents were read; all queries were read-only metadata/policy queries.

## Exit criteria for a future Storage implementation stage

1. Resolve the `teacher-documents` public access exposure through a separately tested authenticated gateway/policy plan without breaking the live app.
2. Decide and test the audio MIME contract for voice and urgent messages.
3. Implement a source-side change capture/outbox for object PUT/overwrite/delete with stable event IDs and tombstones.
4. Perform a complete object baseline with byte counts, SHA-256 manifest and per-object metadata verification.
5. Implement standby authorized reads/downloads and short-lived URL generation for private buckets.
6. Reproduce student-photo, shared-inbox, award-certificate and teacher-document authorization/cleanup behavior.
7. Test offline queues, duplicate retries, partial failures, orphan cleanup, reverse replication and failback with synthetic files in an isolated environment.
8. Prove same-link PWA E2E with manager and teacher accounts before any traffic shift.

**Stage 7 status: AUDIT CLOSED — STORAGE IMPLEMENTATION / ACCEPTANCE BLOCKED.**
