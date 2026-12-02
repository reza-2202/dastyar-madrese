# Read-only live Supabase schema inventory — 2026-12-02

Source: connected personal-school Supabase project, `public` schema, fetched with a read-only table/schema listing on 2026-12-02.

Scope: table names, columns, PostgreSQL types, nullability, primary keys and foreign-key metadata only. No row contents, passwords, tokens, file contents or other user records were read into this document.

The live project currently exposes 27 public tables. RLS is enabled on all 27 tables in this inventory. This inventory is a compatibility reference, not approval to replicate every table or expose it through the backup API.

## Tables and columns

### `profiles`
- Primary key: `id`
- RLS enabled: yes
- `id`: `uuid` (not marked nullable)
- `full_name`: `text` (not marked nullable)
- `role`: `text` (not marked nullable)
- `class_name`: `text` (nullable)
- `created_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- Foreign keys:
  - `teacher_entries_teacher_id_fkey`: `teacher_id` → `profiles`(`id`)
  - `profiles_id_fkey`: `id` → `auth.users`(`id`)

### `teacher_entries`
- Primary key: `id`
- RLS enabled: yes
- `id`: `bigint` (not marked nullable)
- `teacher_id`: `uuid` (not marked nullable)
- `entry_type`: `text` (not marked nullable)
- `entry_date`: `text` (not marked nullable)
- `student_name`: `text` (nullable)
- `subject`: `text` (nullable)
- `details`: `text` (not marked nullable)
- `created_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- Foreign keys:
  - `teacher_entries_teacher_id_fkey`: `teacher_id` → `profiles`(`id`)

### `sa_users`
- Primary key: `id`
- RLS enabled: yes
- `id`: `text` (not marked nullable)
- `username`: `text` (not marked nullable)
- `password`: `text` (not marked nullable)
- `full_name`: `text` (not marked nullable)
- `role`: `text` (not marked nullable)
- `class_ids`: `ARRAY` (nullable; default: `'{}'::text[]`)
- `created_at`: `timestamp with time zone` (nullable; default: `now()`)

### `sa_classes`
- Primary key: `id`
- RLS enabled: yes
- `id`: `text` (not marked nullable)
- `label`: `text` (not marked nullable)
- `grade`: `text` (not marked nullable)
- `section`: `text` (not marked nullable)
- `teacher_name`: `text` (nullable)
- `teacher_user`: `text` (nullable)
- Foreign keys:
  - `sa_students_class_id_fkey`: `class_id` → `sa_classes`(`id`)

### `sa_students`
- Primary key: `id`
- RLS enabled: yes
- `id`: `text` (not marked nullable)
- `first_name`: `text` (not marked nullable)
- `last_name`: `text` (not marked nullable)
- `code`: `text` (not marked nullable)
- `class_id`: `text` (nullable)
- `father_name`: `text` (nullable)
- `created_at`: `timestamp with time zone` (nullable; default: `now()`)
- `shad_phone`: `text` (nullable)
- `emergency_phone_1`: `text` (nullable)
- `emergency_phone_2`: `text` (nullable)
- `emergency_phone_3`: `text` (nullable)
- `nationality`: `text` (nullable)
- `birth_date`: `text` (nullable)
- `photo_path`: `text` (nullable)
- Foreign keys:
  - `sa_students_class_id_fkey`: `class_id` → `sa_classes`(`id`)

### `sa_attendance`
- Primary key: `id`
- RLS enabled: yes
- `id`: `text` (not marked nullable)
- `student_id`: `text` (not marked nullable)
- `class_id`: `text` (not marked nullable)
- `date`: `text` (not marked nullable)
- `status`: `text` (not marked nullable)
- `recorded_by`: `text` (nullable)
- `created_at`: `timestamp with time zone` (nullable; default: `now()`)
- `weekday`: `text` (nullable)
- `notice_approved`: `boolean` (not marked nullable; default: `false`)
- `notice_approved_by`: `text` (nullable)
- `notice_approved_at`: `timestamp with time zone` (nullable)

### `sa_scores`
- Primary key: `id`
- RLS enabled: yes
- `id`: `text` (not marked nullable)
- `student_id`: `text` (not marked nullable)
- `subject`: `text` (not marked nullable)
- `score`: `double precision` (nullable)
- `level`: `text` (nullable)
- `updated_at`: `timestamp with time zone` (nullable; default: `now()`)

### `sa_competencies`
- Primary key: `id`
- RLS enabled: yes
- `id`: `text` (not marked nullable)
- `student_id`: `text` (not marked nullable)
- `name`: `text` (not marked nullable)
- `level`: `text` (nullable)

### `sa_activities`
- Primary key: `id`
- RLS enabled: yes
- `id`: `text` (not marked nullable)
- `student_id`: `text` (not marked nullable)
- `class_id`: `text` (not marked nullable)
- `type`: `text` (nullable)
- `subject`: `text` (nullable)
- `weekday`: `text` (nullable)
- `date`: `text` (nullable)
- `level`: `text` (nullable)
- `notes`: `text` (nullable)
- `recorded_by`: `text` (nullable)
- `created_at`: `timestamp with time zone` (nullable; default: `now()`)
- `score`: `double precision` (nullable)
- `teacher_group`: `text` (nullable)

### `sa_evaluations`
- Primary key: `id`
- RLS enabled: yes
- `id`: `text` (not marked nullable)
- `student_id`: `text` (not marked nullable)
- `class_id`: `text` (not marked nullable)
- `month`: `text` (nullable)
- `subject`: `text` (nullable)
- `weekday`: `text` (nullable)
- `date`: `text` (nullable)
- `score`: `double precision` (nullable)
- `level`: `text` (nullable)
- `notes`: `text` (nullable)
- `recorded_by`: `text` (nullable)
- `created_at`: `timestamp with time zone` (nullable; default: `now()`)

### `sa_documents`
- Primary key: `id`
- RLS enabled: yes
- `id`: `text` (not marked nullable)
- `file_name`: `text` (not marked nullable)
- `title`: `text` (nullable)
- `storage_path`: `text` (not marked nullable)
- `file_url`: `text` (not marked nullable)
- `mime_type`: `text` (nullable)
- `file_size`: `bigint` (nullable)
- `teacher_name`: `text` (nullable)
- `teacher_username`: `text` (nullable)
- `uploaded_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- `class_id`: `text` (nullable)
- `class_name`: `text` (nullable)
- `copies_count`: `integer` (not marked nullable; default: `1`)
- `description`: `text` (nullable)
- `exam_name`: `text` (nullable)
- `exam_date`: `text` (nullable)
- `papers_used`: `integer` (not marked nullable; default: `1`)
- `print_sides`: `text` (not marked nullable; default: `'single'::text`)
- `print_status`: `text` (not marked nullable; default: `'pending'::text`)
- `printed_at`: `timestamp with time zone` (nullable)
- `printed_by`: `text` (nullable)

### `sa_messages`
- Primary key: `id`
- RLS enabled: yes
- `id`: `text` (not marked nullable)
- `sender_name`: `text` (nullable)
- `sender_username`: `text` (nullable)
- `sender_role`: `text` (nullable)
- `message_text`: `text` (nullable)
- `audio_url`: `text` (nullable)
- `created_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- `kind`: `text` (not marked nullable; default: `'chat'::text`)
- `recipient_usernames`: `jsonb` (not marked nullable; default: `'[]'::jsonb`)
- `class_ids`: `jsonb` (not marked nullable; default: `'[]'::jsonb`)
- `class_labels`: `jsonb` (not marked nullable; default: `'[]'::jsonb`)
- `share_enabled`: `boolean` (not marked nullable; default: `false`)
- `read_by`: `jsonb` (not marked nullable; default: `'[]'::jsonb`)
- `from_user`: `text` (nullable)
- `to_user`: `text` (nullable)
- `body`: `text` (nullable)

### `sa_discipline`
- Primary key: `id`
- RLS enabled: yes
- `id`: `text` (not marked nullable)
- `student_id`: `text` (not marked nullable)
- `class_id`: `text` (not marked nullable)
- `date`: `text` (not marked nullable)
- `weekday`: `text` (nullable)
- `details`: `text` (not marked nullable)
- `created_by`: `text` (nullable)
- `created_role`: `text` (nullable)
- `status`: `text` (not marked nullable; default: `'pending'::text`)
- `approved_by`: `text` (nullable)
- `approved_at`: `timestamp with time zone` (nullable)
- `decision_text`: `text` (nullable)
- `created_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- `category`: `text` (nullable)
- `feedback`: `text` (nullable)
- `invite_date`: `text` (nullable)
- `invite_time`: `text` (nullable)

### `sa_finance`
- Primary key: `id`
- RLS enabled: yes
- `id`: `text` (not marked nullable)
- `student_id`: `text` (not marked nullable)
- `class_id`: `text` (not marked nullable)
- `date`: `text` (not marked nullable)
- `amount`: `numeric` (not marked nullable)
- `topic`: `text` (not marked nullable)
- `notes`: `text` (nullable)
- `created_by`: `text` (nullable)
- `created_role`: `text` (nullable)
- `status`: `text` (not marked nullable; default: `'pending'::text`)
- `approved_by`: `text` (nullable)
- `approved_at`: `text` (nullable)
- `approval_text`: `text` (nullable)
- `created_at`: `timestamp with time zone` (not marked nullable; default: `now()`)

### `sa_parent_portal_packages`
- Primary key: `class_id`
- RLS enabled: yes
- `class_id`: `text` (not marked nullable)
- `token`: `text` (not marked nullable)
- `package`: `jsonb` (not marked nullable)
- `enabled`: `boolean` (not marked nullable; default: `true`)
- `expires_at`: `timestamp with time zone` (nullable)
- `updated_by`: `text` (nullable)
- `updated_at`: `timestamp with time zone` (not marked nullable; default: `now()`)

### `sa_weekly_schedules`
- Primary key: `id`
- RLS enabled: yes
- `id`: `text` (not marked nullable)
- `class_id`: `text` (not marked nullable)
- `owner`: `text` (not marked nullable)
- `owner_name`: `text` (nullable)
- `updated_at`: `text` (nullable)
- `slots`: `jsonb` (not marked nullable; default: `'{}'::jsonb`)
- `created_at`: `timestamp with time zone` (not marked nullable; default: `now()`)

### `sa_shared_inbox_tokens`
- Primary key: `id`
- RLS enabled: yes
- `id`: `uuid` (not marked nullable; default: `gen_random_uuid()`)
- `token_hash`: `text` (not marked nullable)
- `role`: `text` (not marked nullable)
- `teacher_username`: `text` (nullable)
- `teacher_name`: `text` (nullable)
- `class_ids`: `jsonb` (not marked nullable; default: `'[]'::jsonb`)
- `active`: `boolean` (not marked nullable; default: `true`)
- `created_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- `last_used_at`: `timestamp with time zone` (nullable)
- `class_names`: `jsonb` (not marked nullable; default: `'[]'::jsonb`)
- Foreign keys:
  - `sa_shared_inbox_files_token_id_fkey`: `token_id` → `sa_shared_inbox_tokens`(`id`)

### `sa_shared_inbox_bootstrap`
- Primary key: `id`
- RLS enabled: yes
- `id`: `boolean` (not marked nullable; default: `true`)
- `token_hash`: `text` (not marked nullable)
- `used`: `boolean` (not marked nullable; default: `false`)
- `created_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- `used_at`: `timestamp with time zone` (nullable)

### `sa_shared_inbox_files`
- Primary key: `id`
- RLS enabled: yes
- `id`: `uuid` (not marked nullable; default: `gen_random_uuid()`)
- `token_id`: `uuid` (not marked nullable)
- `teacher_username`: `text` (not marked nullable)
- `teacher_name`: `text` (not marked nullable)
- `class_ids`: `jsonb` (not marked nullable; default: `'[]'::jsonb`)
- `class_names`: `jsonb` (not marked nullable; default: `'[]'::jsonb`)
- `file_name`: `text` (not marked nullable)
- `storage_path`: `text` (not marked nullable)
- `mime_type`: `text` (nullable)
- `file_size`: `bigint` (not marked nullable; default: `0`)
- `title`: `text` (nullable)
- `source`: `text` (not marked nullable; default: `'share'::text`)
- `status`: `text` (not marked nullable; default: `'received'::text`)
- `created_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- `updated_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- Foreign keys:
  - `sa_shared_inbox_files_token_id_fkey`: `token_id` → `sa_shared_inbox_tokens`(`id`)

### `sa_student_photo_tokens`
- Primary key: `id`
- RLS enabled: yes
- `id`: `uuid` (not marked nullable; default: `gen_random_uuid()`)
- `token`: `text` (not marked nullable)
- `user_id`: `text` (not marked nullable)
- `username`: `text` (not marked nullable)
- `role`: `text` (not marked nullable)
- `class_ids`: `ARRAY` (not marked nullable; default: `'{}'::text[]`)
- `expires_at`: `timestamp with time zone` (not marked nullable; default: `(now() + '12:00:00'::interval)`)
- `created_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- `last_used_at`: `timestamp with time zone` (nullable)

### `sa_teacher_parent_link_permission`
- Primary key: `id`
- RLS enabled: yes
- `id`: `boolean` (not marked nullable; default: `true`)
- `enabled`: `boolean` (not marked nullable; default: `false`)
- `updated_by`: `text` (nullable)
- `updated_at`: `timestamp with time zone` (not marked nullable; default: `now()`)

### `sa_achievements`
- Primary key: `id`
- RLS enabled: yes
- `id`: `text` (not marked nullable)
- `student_id`: `text` (not marked nullable)
- `class_id`: `text` (not marked nullable)
- `kind`: `text` (not marked nullable)
- `status`: `text` (not marked nullable; default: `'pending'::text`)
- `title`: `text` (not marked nullable)
- `category`: `text` (nullable)
- `reason`: `text` (not marked nullable)
- `source_section`: `text` (nullable)
- `source_record_id`: `text` (nullable)
- `created_by`: `text` (not marked nullable)
- `created_by_username`: `text` (not marked nullable)
- `created_role`: `text` (not marked nullable)
- `target_teacher_username`: `text` (nullable)
- `reviewed_by`: `text` (nullable)
- `reviewed_at`: `timestamp with time zone` (nullable)
- `decision_text`: `text` (nullable)
- `award_type`: `text` (nullable)
- `medal_level`: `text` (nullable)
- `medal_image_url`: `text` (nullable)
- `created_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- `updated_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- `date`: `text` (nullable)
- `manager_hidden`: `boolean` (not marked nullable; default: `false`)
- `manager_hidden_by`: `text` (nullable)
- `manager_hidden_at`: `timestamp with time zone` (nullable)
- `certificate_path`: `text` (nullable)

### `sa_student_guidance`
- Primary key: `id`
- RLS enabled: yes
- `id`: `text` (not marked nullable)
- `student_id`: `text` (not marked nullable)
- `class_id`: `text` (not marked nullable)
- `source_type`: `text` (not marked nullable)
- `source_id`: `text` (nullable)
- `month`: `text` (nullable)
- `subject`: `text` (nullable)
- `guidance`: `text` (not marked nullable; default: `''::text`)
- `homework`: `text` (not marked nullable; default: `''::text`)
- `duration`: `text` (nullable)
- `created_by`: `text` (nullable)
- `created_role`: `text` (nullable)
- `created_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- `updated_at`: `timestamp with time zone` (not marked nullable; default: `now()`)

### `sa_homework_tasks`
- Primary key: `id`
- RLS enabled: yes
- `id`: `uuid` (not marked nullable; default: `gen_random_uuid()`)
- `guidance_id`: `text` (not marked nullable)
- `student_id`: `text` (not marked nullable)
- `class_id`: `text` (not marked nullable)
- `source_type`: `text` (nullable)
- `source_id`: `text` (nullable)
- `subject`: `text` (nullable)
- `homework`: `text` (not marked nullable)
- `guidance`: `text` (nullable)
- `duration`: `text` (nullable)
- `assigned_by`: `text` (nullable)
- `assigned_role`: `text` (nullable)
- `assigned_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- `due_date`: `date` (not marked nullable)
- `active`: `boolean` (not marked nullable; default: `true`)
- `created_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- `updated_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- `completed_at`: `timestamp with time zone` (nullable)
- `completed_by`: `text` (nullable)
- `completed_role`: `text` (nullable)
- Foreign keys:
  - `sa_homework_feedback_task_id_fkey`: `task_id` → `sa_homework_tasks`(`id`)

### `sa_homework_feedback`
- Primary key: `id`
- RLS enabled: yes
- `id`: `uuid` (not marked nullable; default: `gen_random_uuid()`)
- `task_id`: `uuid` (not marked nullable)
- `student_id`: `text` (not marked nullable)
- `class_id`: `text` (not marked nullable)
- `status`: `text` (not marked nullable)
- `comment`: `text` (not marked nullable; default: `''::text`)
- `next_step`: `text` (not marked nullable; default: `''::text`)
- `teacher_username`: `text` (nullable)
- `teacher_name`: `text` (nullable)
- `created_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- Foreign keys:
  - `sa_homework_feedback_task_id_fkey`: `task_id` → `sa_homework_tasks`(`id`)

### `sa_class_homework`
- Primary key: `id`
- RLS enabled: yes
- `id`: `uuid` (not marked nullable; default: `gen_random_uuid()`)
- `class_id`: `text` (not marked nullable)
- `class_name`: `text` (not marked nullable; default: `''::text`)
- `title`: `text` (not marked nullable; default: `'تکالیف امروز کلاس'::text`)
- `items`: `jsonb` (not marked nullable; default: `'[]'::jsonb`)
- `assigned_by`: `text` (not marked nullable; default: `''::text`)
- `assigned_username`: `text` (not marked nullable; default: `''::text`)
- `assigned_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- `due_date`: `date` (not marked nullable)
- `active`: `boolean` (not marked nullable; default: `true`)
- `created_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- `updated_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- Foreign keys:
  - `sa_class_homework_feedback_task_id_fkey`: `task_id` → `sa_class_homework`(`id`)

### `sa_class_homework_feedback`
- Primary key: `id`
- RLS enabled: yes
- `id`: `uuid` (not marked nullable; default: `gen_random_uuid()`)
- `task_id`: `uuid` (not marked nullable)
- `class_id`: `text` (not marked nullable)
- `student_id`: `text` (not marked nullable)
- `status`: `text` (not marked nullable)
- `comment`: `text` (not marked nullable; default: `''::text`)
- `teacher_username`: `text` (not marked nullable; default: `''::text`)
- `teacher_name`: `text` (not marked nullable; default: `''::text`)
- `created_at`: `timestamp with time zone` (not marked nullable; default: `now()`)
- Foreign keys:
  - `sa_class_homework_feedback_task_id_fkey`: `task_id` → `sa_class_homework`(`id`)

## Failover implications

1. The backup must preserve exact types and semantics, not just JSON field names. In particular, the live schema includes `uuid`, `bigint`, `numeric`, `double precision`, `date`, `timestamptz`, `boolean`, `jsonb`, and PostgreSQL text arrays. A JSON-only D1 mirror is not by itself a drop-in PostgREST replacement.
2. `sa_users` contains a legacy `password` column. It must never be copied into a public mirror, D1 row API, logs, or replication payload. Authentication must be migrated through a separately reviewed credential provisioning/reset design.
3. Token-bearing and security-sensitive tables such as `sa_shared_inbox_tokens`, `sa_shared_inbox_bootstrap`, and `sa_student_photo_tokens` must not be exposed as ordinary teacher REST resources. Any required behavior must be implemented through narrowly scoped server-side functions.
4. `sa_parent_contacts` is absent from this live public table inventory even though the PWA source references it. This discrepancy must be resolved from the actual application calls and deployment history; do not create an assumed schema.
5. RLS being enabled does not prove that the current policies enforce the intended teacher/class boundaries. Role policy parity must be independently reviewed before any D1 REST reads or writes are enabled.
6. No migration, table, policy, storage object, Worker deployment, D1 deployment, or teacher traffic was changed by this read-only inventory.
