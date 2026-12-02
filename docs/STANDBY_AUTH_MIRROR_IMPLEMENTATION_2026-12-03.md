# Standby auth mirror implementation — 2026-12-03

## Scope and release safety

Branch-only implementation and synthetic tests. No production Supabase query, account export, password read, D1 migration, Worker deployment, secret setup, PWA change, teacher login, or teacher traffic activation was performed in this stage. Supabase remains the primary backend. The existing school URL and live PWA remain unchanged.

## Implemented

1. Extracted legacy account conversion into `supabase/functions/school-auth-sync/auth-user-transform.ts`.
   - Validates source user ID, username, password bounds, display-name bounds, role, source revision, and assigned class IDs.
   - Converts the legacy password only inside the trusted server-side Edge Function runtime using PBKDF2-SHA256 with 310,000 iterations and a fresh random 16-byte salt.
   - Returns only the derived hash, salt, KDF metadata, identity, role, class scope, and revision. It never includes the legacy `password` field.
   - Maps legacy `admin` to Worker `manager`.

2. Updated the auth sync bridge to use the independently testable transform function. The bridge remains secret-gated and has not been deployed or invoked.

3. Preserved the PWA-visible account name:
   - Added branch-only D1 migration `0014_school_auth_display_name.sql`.
   - Auth replication receiver validates and stores `display_name` alongside the normalized username and password hash.
   - Worker `/auth/login` and `/auth/me` return the display name as `full_name`, without returning any password/hash/salt fields.
   - Source `auth_revision` trigger now advances when `full_name` changes, so display-name changes are not silently missed by incremental auth mirroring.

4. Added automated tests:
   - Synthetic account conversion and independent PBKDF2 verification.
   - Fresh salt uniqueness.
   - Legacy manager role mapping.
   - Rejection of malformed credentials, names, roles, revisions, and class scope.
   - Auth replication receiver checks for display-name persistence.
   - Login/session profile checks for `full_name`.
   - D1 migration guard checks that the migration is additive, retains existing rows by design, and does not alter credentials or account authority.

## Important compatibility limitation still open

The existing PWA's login screen still authenticates directly against the legacy `sa_users` table and stores remembered credentials in its current offline model. This stage did not connect that screen to Worker sessions. The existing manager workflow also expects to view/manage teacher passwords; one-way password hashes cannot support revealing stored teacher passwords. Before PWA integration, that workflow must be redesigned as manager-authorized password reset/change with audit and session revocation, and the offline remembered-login model needs a separate safe compatibility plan.

## Required next gates

- Run and verify the newest CI jobs including the D1 migration test.
- Complete manager password reset/change contract and role/class authorization mapping.
- Design PWA login bridge and offline/session persistence without writing bearer tokens or plaintext passwords to persistent storage.
- Build full CRUD/RPC/Edge Function/Storage/Realtime parity and server-side authorization.
- Run end-to-end synthetic tests for account sync, role isolation, password change, disable/revoke, and failback.
- Only after all gates pass, request separate explicit authorization for any production configuration or live PWA release.

**Decision:** keep the existing PWA and all teacher traffic on Supabase. The standby auth mirror is still a development artifact and is not ready for teacher use.
