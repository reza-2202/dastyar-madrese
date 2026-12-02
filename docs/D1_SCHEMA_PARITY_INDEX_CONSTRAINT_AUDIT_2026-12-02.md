# D1 schema parity — index and constraint verification (2026-12-02)

## Scope and safety

Read-only comparison of the active Supabase catalog for project `ulaxykeiusmihfvuxnxy` against the isolated school D1 schema laboratory `9612752e-ecf5-43ec-b2f4-82a01ce4830e`, plus inspection of the lab's current `sqlite_master` definitions and `PRAGMA table_info` output.

No production Supabase rows, policies, functions, grants, Storage objects, D1 production database, Worker deployment, Pages deployment, or live PWA files were changed. The D1 lab contains no school production rows. Do not treat this report as approval to merge or cut over.

## Index inventory

The live source currently exposes 52 indexes across its 27 public application tables. The breakdown is:

- 27 primary-key indexes
- 11 additional unique-constraint indexes
- 14 non-unique workload indexes

The D1 schema represents primary keys and unique constraints inline in table definitions, so they are not all visible as named `CREATE INDEX` statements in the schema SQL. The 14 explicitly named D1 workload indexes were compared with the 14 non-unique PostgreSQL index definitions by table, ordered columns, and ASC/DESC direction. All 14 signatures match:

- `sa_achievements_class_status_idx`
- `sa_achievements_student_date_idx`
- `sa_class_homework_assigned_idx`
- `sa_class_homework_class_due_idx`
- `sa_class_homework_feedback_class_idx`
- `sa_class_homework_feedback_task_idx`
- `sa_homework_feedback_student_idx`
- `sa_homework_feedback_task_idx`
- `sa_homework_tasks_class_due_idx`
- `sa_homework_tasks_student_idx`
- `sa_messages_kind_created_at_idx`
- `sa_student_guidance_class_source_idx`
- `sa_student_guidance_student_created_idx`
- `teacher_entries_teacher_created_idx`

The 11 source unique constraints are represented in D1 table definitions with the same ordered columns:

- `sa_attendance(student_id, class_id, date)`
- `sa_competencies(student_id, name)`
- `sa_homework_tasks(guidance_id)`
- `sa_parent_portal_packages(token)`
- `sa_scores(student_id, subject)`
- `sa_shared_inbox_files(storage_path)`
- `sa_shared_inbox_tokens(token_hash)`
- `sa_student_photo_tokens(token)`
- `sa_students(code)`
- `sa_users(username)`
- `sa_weekly_schedules(class_id, owner)`

The 27 source primary keys are also represented in D1. The extra `school_auth_users` table is a lab-only authentication boundary and is not one of the source application tables.

## Foreign keys

The live source has six declared foreign keys. D1 has corresponding relationships. Five application relationships preserve their source target and delete action. The remaining auth relationship is intentionally remapped:

- Source: `profiles.id -> auth.users.id ON DELETE CASCADE`
- Lab: `profiles.id -> school_auth_users.user_id ON DELETE CASCADE`

This is a deliberate isolation/authentication design difference, not a byte-for-byte schema match. It still needs transactional account-provisioning and identity-lifecycle tests before release.

## CHECK constraints

All 14 source CHECK requirements have corresponding D1 validation in the lab schema. This includes role/status enumerations, homework item-array validation, feedback states, positive finance amounts, and the singleton-row constraints. D1 also contains additional defensive checks for JSON validity/shape and integer booleans.

The finance constraint is stronger in the lab after migration `004_finance_integer_toman.sql`: positive whole-number Toman values are required, whereas the source PostgreSQL NUMERIC constraint only requires a positive amount. This matches the current school UI's whole-Toman input contract but must remain enforced by the future Worker write path using `parseTomanAmount()`. That helper is not yet connected to a live REST route.

This comparison establishes presence and intended accepted-value behavior for the listed constraints; it is not a general PostgreSQL-to-SQLite expression translator. JSONB operators, SQL NULL semantics, collations, timestamp parsing, and conflict-target behavior still require endpoint-level tests.

## Remaining schema and application blockers

1. **Defaults:** the earlier column-level audit found 85 explicit source defaults and 52 corresponding D1 columns without a directly equivalent D1 default. Some differences are syntax-equivalent (for example `now()` and `CURRENT_TIMESTAMP`); the remaining cases must be resolved table-by-table. Do not add blanket defaults or assume client payloads always include them. The future authenticated write gateway must explicitly define and test default behavior for omitted fields.
2. **Type semantics:** UUIDs are represented as text; timestamptz as text; JSONB and PostgreSQL text arrays as serialized text; integer identity uses SQLite integer/autoincrement behavior; and finance Toman is now INTEGER. These mappings need serialization, validation, ordering, and range tests at the API boundary. SQLite TEXT storage does not recreate PostgreSQL JSONB or array operators.
3. **Parent-contact feature:** the current PWA actively reads, upserts, and deletes `sa_parent_contacts`, but the live Supabase catalog and migration history do not contain that table and no corresponding RLS policy exists. It is not in the 27-table source inventory or D1 lab. Do not invent a table from the client payload; decide its intended persistence and access rules, then design schema/RLS/retry behavior as a separate reviewed change. See `docs/FAILOVER_PARENT_CONTACTS_SCHEMA_AUDIT_2026-12-01.md`.
4. **Authentication compatibility:** the lab PBKDF2 login is not compatible with the current manager-managed, manager-visible password workflow. The current PWA still relies on the legacy `sa_users.password` contract and offline behavior. Preserve this requirement; do not merge or switch traffic until a secure, recoverable manager-only credential design and full client compatibility are tested.
5. **REST/Storage/RPC/Functions:** data routes remain fail-closed with HTTP 501. No complete role/class-scoped gateway exists. No live synchronization or teacher-to-manager real-time behavior has been replaced or proven on the Worker.
6. **Replication and recovery:** the replication POC and logical D1 backup rehearsal do not establish bidirectional conflict-safe school-data migration or Storage recovery.

## Release decision

**PARTIAL — not production-ready.** The 14 workload index signatures, 11 unique constraints, 27 primary keys, and six FK relationships have been accounted for, with the auth-boundary mapping explicitly identified. This narrows the schema-parity work but does not close defaults, cross-engine type behavior, credential compatibility, authorization, missing parent-contact persistence, Storage/functions, real-time/offline sync, or full restore/failback gates.

Keep PR #214 Draft and unmerged. No production migration, blanket RLS/grant change, Worker deployment, Pages deployment, or teacher traffic switch is authorized by this audit.
