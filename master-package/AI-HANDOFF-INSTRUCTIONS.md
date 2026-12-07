# AI implementation handoff — Master School Platform

You are continuing the Dastyar School Master Package project. Read this file and the architecture/roadmap documents before editing.

## Non-negotiable safety rules

1. Never modify the source school's production GitHub `main` branch or production Supabase project.
2. Work only on the dedicated master-package working branch or a separately approved new repository.
3. Do not include real student/staff records, production exports, secrets, service-role keys, passwords, signing keys or private tokens in source, ZIPs, logs or prompts.
4. Do not claim tests passed unless you actually ran them and can report the command, environment and result.
5. Do not publish/deploy or apply migrations to a real school without explicit owner approval.
6. Preserve existing educational features and offline behavior. No feature removal as a shortcut.

## Product target

The product supports:
- dedicated deployment per school with separate GitHub/app configuration and Supabase project;
- centrally hosted multi-school subscription service with monthly and annual plans;
- central hosting with dedicated tenant database/project where required;
- future multiple application servers, warm standby and tested disaster recovery.

Read:
- `master-package/architecture/MASTER-PRODUCT-ARCHITECTURE.md`
- `master-package/IMPLEMENTATION-ROADMAP.md`
- `master-package/architecture/CONFIG-AND-PROVIDER-CONTRACT.md`
- `master-package/SECURITY-REVIEW.md`
- `master-package/SOURCE-AUDIT-2026-12-07.md`

## Required working method

- First inspect current branch, commits and files; do not assume earlier notes are current.
- Make small, reviewable commits.
- Before editing a file, inspect its current contents and dependencies.
- Use tests/static checks after each logical change.
- Keep a change log with files changed, reason, tests run and remaining risks.
- Ask before any destructive operation, production deployment, billing activation or paid resource creation.
- Never store credentials in repository files. Use environment secrets in the target service.

## Handoff sequence

1. Verify that this repository and branch are the intended staging target.
2. Confirm access to the separately designated new GitHub repository and Supabase organization/project.
3. Do not create paid resources. Do not create a production project unless explicitly approved.
4. Implement the school configuration/build pipeline and safe artifact allow-list.
5. Validate a clean install in a disposable Supabase project.
6. Continue through the release gates in the roadmap.
7. Return a factual completion report and a list of owner actions still required.

## Important distinction

A second ChatGPT account's connectors may be used for the new GitHub/Supabase resources, but that does not make the two accounts' credentials or permissions interchangeable. The human owner must explicitly grant access and accept invitations. Never ask for passwords or private keys in chat.


## New implementation files added during the current build

- `master-package/tools/generate-school-config.mjs`: generates and validates the school-specific public `school-config.js` from environment variables. It accepts only a Supabase publishable/anon key and never reads a service-role key.
- `master-package/config/deployment.env.example`: placeholder-only environment variable template.
- `master-package/database/control-plane-schema.sql`: initial private control-plane metadata schema for tenants, domains, plans, subscriptions, entitlements, server nodes, tenant placement, backup/restore metadata, invoices, billing events and audit history. It is for a separate disposable control-plane project only.
- `master-package/database/TENANT-ISOLATION-DESIGN.md`: table-by-table inventory and migration/security requirements for all 30 school application tables. This is a design document, not a migration.
- `master-package/tests/control-plane-schema.test.mjs`: static safety checks for the control-plane schema.
- `master-package/RELEASE-STATUS.md`: current factual status and release blockers.

The school configuration contract now includes `deployment.mode` with exactly three supported values: `dedicated`, `shared`, and `hybrid`. This setting selects a profile but does not itself enforce tenant isolation. Shared and hybrid use remain blocked until the auth and tenant-isolation prerequisites are implemented and tested.

The GitHub Actions workflow `.github/workflows/master-package-checks.yml` includes syntax checks, the Node regression suite and manual `workflow_dispatch`. Do not claim the latest suite passed unless a run on the latest commit is visible and successful.


- `master-package/runtime/backend-provider-runtime.js`: initial backend adapter boundary. The main app now creates its Supabase client through this boundary, and the parent portal's RPC/table REST requests use it. This is intentionally partial: audit and move the remaining direct REST, Storage and Edge Function requests in `index.html` behind provider methods before claiming provider portability.
- `master-package/tests/backend-provider-runtime.test.mjs`: provider boundary tests (client creation, REST request, path validation and unsupported provider handling).
