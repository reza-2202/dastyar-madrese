# PostgreSQL-to-Worker network E2E test

This workflow provisions a disposable PostgreSQL 16 service inside GitHub Actions. It applies only the synthetic fixture in this directory, reads its transactional outbox, signs the exact payload, and sends it over HTTPS to the separately deployed replication-lab Worker and its isolated D1 database.

## One-time repository setup

Add a GitHub Actions repository secret named `REPLICATION_LAB_HMAC_SECRET` whose value is the exact HMAC secret configured on the isolated Worker. Do not put the value in source code, workflow YAML, commit messages, issue comments, or logs. The secret is not available to the assistant's GitHub connection, so the owner must add it in GitHub repository Settings → Secrets and variables → Actions.

Then run **Isolated PostgreSQL to D1 replication E2E** from the Actions tab using **Run workflow**.

## What it verifies

1. PostgreSQL trigger creates exactly three ordered outbox events: insert, update, delete.
2. The signed batch is accepted by the real HTTPS Worker and D1 receiver.
3. The contiguous receiver cursor reaches sequence 3.
4. Replaying the exact same batch is idempotent.
5. Reusing an event ID with altered content is rejected.
6. The synthetic source row is deleted after the three source operations.

## Important limits

- This is a one-shot test against the currently empty, isolated replication-lab D1. Do not run it a second time unless the lab D1 inbox, rows, and cursor are deliberately reset first.
- It never connects to Supabase, the school production Worker/D1, Pages, or commercial resources.
- A successful workflow validates network delivery and this synthetic protocol only; it does not prove production schema parity, auth integration, file replication, failover/failback, or readiness to move teacher traffic.
