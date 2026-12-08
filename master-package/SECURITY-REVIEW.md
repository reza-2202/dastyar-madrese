# Security review notes — master package preparation

This review is based on read-only inspection of the current Supabase project. No security settings or data were changed.

## Findings requiring review before commercial release

1. Supabase security checks reported 18 SECURITY DEFINER functions executable by the `anon` role and 15 executable by `authenticated`. Some are intentional RPCs that accept application username/password parameters, but their grants and authorization logic must be reviewed function-by-function. Do not blanket-revoke or change SECURITY DEFINER to INVOKER without regression tests.
2. The security advisor also reported 27 historical backup tables across `backup_20261126` and `private_backup_20261126_assessment` with RLS disabled. The advisor warns these tables may be exposed to API roles. They are not required in the master package and should be excluded from new school deployments. For the existing project, review API-exposed schemas and access separately; do not enable RLS blindly because that can break access or lock out legitimate workflows.
3. Leaked-password protection for Supabase Auth is disabled. The current school app also uses its own `sa_users` login model; the authentication design must be reviewed before schools are sold access.
4. Three deployed Edge Functions (`student-photos`, `teacher-shared-inbox`, and `restore-shared-inbox`) contain a hard-coded CORS origin for the current GitHub Pages host. These origins must become per-school configuration before cloning to another school. The `award-certificate` function must be checked as part of the same deployment review.
5. Storage buckets include private student photos and teacher shared-inbox files, plus a public teacher-documents bucket. Their policies and access patterns must be verified in a fresh project.
6. The app hard-codes the current Supabase URL/key in both `index.html` and `parents.html`, the GitHub Pages base path in PWA assets, the current school identity and manager/principal labels in generated reports, and local persistence names. These need to be moved into a school build/config layer.
7. The main app uses 35 fixed localStorage keys and an IndexedDB database named `dastyar_offline_db`; the parent portal uses a separate IndexedDB cache. For the existing school, migration must preserve its current local queues/cache. Other schools need a unique namespace so deployments under the same `*.github.io` origin cannot share browser data.

## Safe handling rules

- Do not export production data, passwords, tokens, private keys, or Storage objects into the master package.
- Never include `service_role` credentials in frontend files or ZIP downloads.
- Validate the new schema in a disposable project before using it for a real school.
- Preserve the current production project unchanged while the master package is being prepared.


## CI regression guards — 2026-12-08

A new automated guard, `tests/security-posture-guard.test.mjs`, pins the known release blockers to the current source baseline so they cannot silently disappear from the review record:

- legacy `sa_users.password` custom-password schema;
- broad anonymous/public access policies on student, user and finance records;
- public teacher-document Storage policies;
- SECURITY DEFINER grant review and tenant-isolation migration requirements.

These tests are **not security remediation** and do not make the baseline safe. They deliberately keep the risks visible until a separately reviewed authentication/RLS/Storage migration replaces the unsafe behavior and receives positive authorization tests. The tests are included in the standard Node test glob and must pass before packaging.


## Baseline policy findings — explicit release blockers

The school data baseline currently contains broad permissive policies for anonymous/public access, including unrestricted read/write policies on student and user records and a permissive finance policy. These broad permissive policies are inherited from the current single-school application model and are **not acceptable for a multi-school or commercial deployment**. They must be replaced with role- and school-scoped policies and verified with positive and negative authorization tests before release.

The Storage baseline also contains public teacher-document access policies (including the public upload policy). The bucket and its policies must be made private and access must be mediated by authenticated, school-scoped authorization before release.
