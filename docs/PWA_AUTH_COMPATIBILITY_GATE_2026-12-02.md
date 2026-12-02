# PWA authentication compatibility gate — 2026-12-02

Scope: read-only source review of the current personal-school PWA on branch `school-efficiency-cache-20261202`. No login code, passwords, production database, or deployed Worker were changed.

## What the existing PWA actually does

The current login flow in `index.html`:
- Reads `sa_users` with `select('*').limit(500)` when online.
- Compares the entered password in the browser against the `password` field on the returned user row.
- Uses `username` or `full_name` to locate the account.
- Distinguishes manager and teacher by the existing `role` field.
- Persists remembered credentials locally when the user selects remember-me.
- Uses the locally cached school snapshot when network access fails.
- Manager password changes update the `sa_users.password` field; the current UI expects the manager to be able to view/manage teacher passwords.

## Why the current Worker auth is not a drop-in replacement

The Worker auth foundation uses a separate `school_auth_users` table with PBKDF2 hashes and opaque bearer sessions. It does not read or authenticate the PWA's `sa_users` rows, does not return the `sa_users` shape, and does not implement the PWA's existing PostgREST login query.

Therefore the existing app cannot simply point its Supabase client at the Worker and expect login to work. A separate PBKDF2 account store cannot be assumed to contain the current teacher accounts or their current passwords.

## Required compatibility design before teacher traffic

1. Preserve existing account identifiers, usernames, role and class scope.
2. Do not expose the full `sa_users` table or other teachers' credentials to a teacher session.
3. Preserve the manager's existing password-management workflow through an explicitly manager-authorized endpoint. If password-at-rest encryption is used, only the manager-authorized operation may reveal a password; teacher sessions must never receive it.
4. Authenticate teachers against a controlled account mapping that is synchronized from the existing school account records without changing the production Supabase records.
5. Support existing offline remembered-login behavior without treating a cached credential as proof that the backup accepted a new server-side write.
6. Keep the existing PWA login UI and roles intact; do not silently migrate users to new passwords or require a new login format.
7. Test manager login, each teacher's own login, wrong-password rejection, disabled accounts, role/class scope, password change, offline startup, and failback.

## Current decision

The Worker PBKDF2 auth routes remain isolated and are not wired into the live PWA. The PWA's current authentication behavior must be bridged deliberately before any teacher can be routed to the backup. This is a production safety gate, not a reason to alter the successful live application.

