# Stage 2 — Worker and D1 infrastructure verification (2026-12-04)

## Decision

**Stage 2 is complete as an isolated infrastructure-foundation stage.** This does not mean the standby is ready for application traffic, nor does it authorize a deployment, data import, promotion, or failover.

All checks below were read-only against Cloudflare resources. No DDL/DML, deploy, secret change, worker setting change, DNS change, Pages change, or Supabase operation was performed.

## Verified Cloudflare resource topology

Account: `58e926e34d4affa57b2bf16620d18b33`

| Purpose | Resource | ID / binding | Verified state |
|---|---|---|---|
| School standby Worker | `dastyar-school-sync-server` | Worker script | Exists |
| School standby D1 | `dastyar-school-db` | `250807c4-3b80-4b89-bf7e-429f400e3155` | Bound to Worker as `DB` |
| Isolated replication lab Worker | `dastyar-school-replication-lab-20261201` | Worker script | Exists |
| Isolated lab D1 | `dastyar-school-schema-lab-20261201` | `9612752e-ecf5-43ec-b2f4-82a01ce4830e` | Bound to lab Worker as `DB` |
| Lab signing secret | `REPLICATION_HMAC_SECRET` | Secret binding | Present by binding metadata; value not read |
| Restore rehearsal D1 | `dastyar-school-backup-restore-test-20261201` | `09a30970-b144-4396-8802-1571af67c45e` | Exists; not bound to any of the inspected Workers |
| Legacy secondary Worker/D1 | `dastyar-secondary-server` / `dastyar-secondary-db` | `9014d058-34f6-49eb-9cf0-e3d7a72aa1db` | Separate legacy resource; not used as the school standby |

The school Worker reports compatibility date `2026-11-30`; the lab Worker reports `2026-12-01`. Both use the standard usage model.

## D1 schema and restore verification

A fresh read-only comparison of the school standby D1 and its isolated restore-rehearsal D1 confirmed:

- 46 user/application/control tables in each database.
- 30 explicit indexes in each database.
- 76 total table/index schema objects in each database.
- Every table and index name and SQL definition matched exactly.
- All 46 table row counts matched; 24 total rows in each database.
- `PRAGMA foreign_key_check` returned zero violations on both databases.

This is a current schema-and-logical-state comparison of the retained D1 restore target. It is not a backup of Supabase's authoritative school records or any Storage object bytes.

## Standby safety state

Read-only checks on `dastyar-school-db` returned:

- 23 API registry entries; 0 enabled.
- `school_rows`: 0.
- `school_change_journal`: 0.
- mirrored auth users and sessions: 0.
- replication baselines: 0.
- mirrored Storage objects: 0.
- `school_migration_state.authority_mode = standby`.
- `authority_epoch = 1`.
- `baseline_complete = 0`.
- `storage_complete = 0`.
- `storage_change_sync_ready = 0`.

These empty counts are intentional. No school or teacher records have been imported. No endpoint is enabled for teacher traffic.

## Runtime verification limitation

The Cloudflare account API confirmed Worker existence and D1 bindings. The direct public `/health` request could not be completed from the available execution environment, so this report does not claim a live HTTP health response or that the deployed Worker binary is the current branch source. That runtime/source-version check remains an explicit follow-up before any release action.

## Stage 2 acceptance

| Criterion | Result |
|---|---|
| Dedicated school Worker exists | PASS |
| Correct school D1 is bound to the school Worker | PASS |
| Lab Worker and lab D1 are separate | PASS |
| Restore target is separate and unbound | PASS |
| Current standby schema equals restored schema | PASS |
| All table row counts match | PASS |
| Foreign-key checks clean | PASS |
| Standby authority remains non-primary | PASS |
| APIs remain disabled and no school data imported | PASS |
| Live HTTP health/source-version check | NOT VERIFIED |

**Stage 2 closure:** the isolated Worker/D1 resource topology, binding separation, D1 schema state, and restore rehearsal are verified. The unavailable public HTTP check is carried forward as a release prerequisite; it does not justify enabling traffic.

## Next stage

**Stage 3 — exact schema and data-model compatibility.** This includes PostgreSQL/D1 type and constraint parity, nullability/defaults, foreign keys, money precision, triggers, and resolving the `sa_parent_contacts` source mismatch. No live Supabase schema or school data is to be changed or copied as part of this stage without a separately approved isolated test plan.
