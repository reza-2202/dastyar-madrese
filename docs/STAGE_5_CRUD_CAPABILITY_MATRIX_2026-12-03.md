# Stage 5 — explicit CRUD capability matrix (2026-12-03)

## Purpose

This matrix closes a gap in the Stage 5 assessment: every canonical Supabase relation and every legacy PWA alias now has an explicit generic-CRUD decision. It is metadata for review and test enforcement only; it is not an enablement switch.

## Decision

**All generic INSERT, UPDATE, and DELETE operations remain disabled for every relation.** The 25 canonical Supabase tables are enumerated, plus the D1-only legacy alias `sa_parent_contacts`. No table is promoted to writable merely because it appears in the PWA schema or because the generic writer can serialize JSON.

- 10 PWA relations are explicitly blocked, plus the D1-only legacy alias for missing RPC, trigger, storage, workflow, identity, or messaging parity.
- 8 PWA relations are candidates for a later source-faithful CRUD implementation, but remain disabled until their per-table types/defaults/nullability/checks/foreign keys, role/scope rules, conflict behavior, delete semantics, and failback application pass end-to-end tests.
- 7 canonical source relations outside the PWA generic table allowlist are explicitly classified; token/bootstrap resources are sensitive and never generic CRUD.
- `sa_parent_contacts` is explicitly noncanonical (D1-only) and must never be treated as a Supabase source relation or failback target.

## Files

- `cloudflare/worker/src/postgrest-crud-capabilities.js`: machine-readable fail-closed matrix.
- `cloudflare/worker/test/postgrest-crud-capabilities.test.js`: exhaustive coverage and no-enabled-operation assertions.

## Acceptance boundary

This increment does **not** close Stage 5. The HTTP route still returns 501 for every non-GET `/rest/v1/*` request. The matrix deliberately enables zero operations. Stage 5 remains OPEN until each candidate is implemented with source-equivalent validation, real authenticated actor/scope wiring, atomic D1 row+revision+journal+idempotency behavior, verified primary-side application, and end-to-end POST/PATCH/DELETE/retry/rollback tests. RPC, Edge Function, Storage, and realtime parity remain their own later stages.

No Supabase, deployed D1, Worker/Pages deployment, main branch, school URL, or teacher traffic was modified.
