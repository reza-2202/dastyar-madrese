CREATE SCHEMA IF NOT EXISTS dastyar_private;

CREATE TABLE IF NOT EXISTS dastyar_private.sa_birthday_reminders (id text NOT NULL,
teacher_username text NOT NULL,
student_id text NOT NULL,
class_id text NOT NULL,
birthday_jalali_year integer NOT NULL,
birthday_month integer NOT NULL,
birthday_day integer NOT NULL,
day_offset smallint NOT NULL,
created_at timestamp with time zone NOT NULL DEFAULT now(),
updated_at timestamp with time zone NOT NULL DEFAULT now(),
dismissed_at timestamp with time zone);

CREATE TABLE IF NOT EXISTS public.profiles (id uuid NOT NULL,
full_name text NOT NULL,
role text NOT NULL,
class_name text,
created_at timestamp with time zone NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS public.sa_achievements (id text NOT NULL,
student_id text NOT NULL,
class_id text NOT NULL,
kind text NOT NULL,
status text NOT NULL DEFAULT 'pending'::text,
title text NOT NULL,
category text,
reason text NOT NULL,
source_section text,
source_record_id text,
created_by text NOT NULL,
created_by_username text NOT NULL,
created_role text NOT NULL,
target_teacher_username text,
reviewed_by text,
reviewed_at timestamp with time zone,
decision_text text,
award_type text,
medal_level text,
medal_image_url text,
created_at timestamp with time zone NOT NULL DEFAULT now(),
updated_at timestamp with time zone NOT NULL DEFAULT now(),
date text,
manager_hidden boolean NOT NULL DEFAULT false,
manager_hidden_by text,
manager_hidden_at timestamp with time zone,
certificate_path text);

CREATE TABLE IF NOT EXISTS public.sa_activities (id text NOT NULL,
student_id text NOT NULL,
class_id text NOT NULL,
type text,
subject text,
weekday text,
date text,
level text,
notes text,
recorded_by text,
created_at timestamp with time zone DEFAULT now(),
score double precision,
teacher_group text);

CREATE TABLE IF NOT EXISTS public.sa_attendance (id text NOT NULL,
student_id text NOT NULL,
class_id text NOT NULL,
date text NOT NULL,
status text NOT NULL,
recorded_by text,
created_at timestamp with time zone DEFAULT now(),
weekday text,
notice_approved boolean NOT NULL DEFAULT false,
notice_approved_by text,
notice_approved_at timestamp with time zone);

CREATE TABLE IF NOT EXISTS public.sa_class_homework (id uuid NOT NULL DEFAULT gen_random_uuid(),
class_id text NOT NULL,
class_name text NOT NULL DEFAULT ''::text,
title text NOT NULL DEFAULT 'تکالیف امروز کلاس'::text,
items jsonb NOT NULL DEFAULT '[]'::jsonb,
assigned_by text NOT NULL DEFAULT ''::text,
assigned_username text NOT NULL DEFAULT ''::text,
assigned_at timestamp with time zone NOT NULL DEFAULT now(),
due_date date NOT NULL,
active boolean NOT NULL DEFAULT true,
created_at timestamp with time zone NOT NULL DEFAULT now(),
updated_at timestamp with time zone NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS public.sa_class_homework_feedback (id uuid NOT NULL DEFAULT gen_random_uuid(),
task_id uuid NOT NULL,
class_id text NOT NULL,
student_id text NOT NULL,
status text NOT NULL,
comment text NOT NULL DEFAULT ''::text,
teacher_username text NOT NULL DEFAULT ''::text,
teacher_name text NOT NULL DEFAULT ''::text,
created_at timestamp with time zone NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS public.sa_classes (id text NOT NULL,
label text NOT NULL,
grade text NOT NULL,
section text NOT NULL,
teacher_name text,
teacher_user text);

CREATE TABLE IF NOT EXISTS public.sa_competencies (id text NOT NULL,
student_id text NOT NULL,
name text NOT NULL,
level text);

CREATE TABLE IF NOT EXISTS public.sa_discipline (id text NOT NULL,
student_id text NOT NULL,
class_id text NOT NULL,
date text NOT NULL,
weekday text,
details text NOT NULL,
created_by text,
created_role text,
status text NOT NULL DEFAULT 'pending'::text,
approved_by text,
approved_at timestamp with time zone,
decision_text text,
created_at timestamp with time zone NOT NULL DEFAULT now(),
category text,
feedback text,
invite_date text,
invite_time text);

CREATE TABLE IF NOT EXISTS public.sa_documents (id text NOT NULL,
file_name text NOT NULL,
title text,
storage_path text NOT NULL,
file_url text NOT NULL,
mime_type text,
file_size bigint,
teacher_name text,
teacher_username text,
uploaded_at timestamp with time zone NOT NULL DEFAULT now(),
class_id text,
class_name text,
copies_count integer NOT NULL DEFAULT 1,
description text,
exam_name text,
exam_date text,
papers_used integer NOT NULL DEFAULT 1,
print_sides text NOT NULL DEFAULT 'single'::text,
print_status text NOT NULL DEFAULT 'pending'::text,
printed_at timestamp with time zone,
printed_by text);

CREATE TABLE IF NOT EXISTS public.sa_evaluations (id text NOT NULL,
student_id text NOT NULL,
class_id text NOT NULL,
month text,
subject text,
weekday text,
date text,
score double precision,
level text,
notes text,
recorded_by text,
created_at timestamp with time zone DEFAULT now());

CREATE TABLE IF NOT EXISTS public.sa_finance (id text NOT NULL,
student_id text NOT NULL,
class_id text NOT NULL,
date text NOT NULL,
amount numeric NOT NULL,
topic text NOT NULL,
notes text,
created_by text,
created_role text,
status text NOT NULL DEFAULT 'pending'::text,
approved_by text,
approved_at text,
approval_text text,
created_at timestamp with time zone NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS public.sa_homework_feedback (id uuid NOT NULL DEFAULT gen_random_uuid(),
task_id uuid NOT NULL,
student_id text NOT NULL,
class_id text NOT NULL,
status text NOT NULL,
comment text NOT NULL DEFAULT ''::text,
next_step text NOT NULL DEFAULT ''::text,
teacher_username text,
teacher_name text,
created_at timestamp with time zone NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS public.sa_homework_tasks (id uuid NOT NULL DEFAULT gen_random_uuid(),
guidance_id text NOT NULL,
student_id text NOT NULL,
class_id text NOT NULL,
source_type text,
source_id text,
subject text,
homework text NOT NULL,
guidance text,
duration text,
assigned_by text,
assigned_role text,
assigned_at timestamp with time zone NOT NULL DEFAULT now(),
due_date date NOT NULL,
active boolean NOT NULL DEFAULT true,
created_at timestamp with time zone NOT NULL DEFAULT now(),
updated_at timestamp with time zone NOT NULL DEFAULT now(),
completed_at timestamp with time zone,
completed_by text,
completed_role text);

CREATE TABLE IF NOT EXISTS public.sa_messages (id text NOT NULL,
sender_name text,
sender_username text,
sender_role text,
message_text text,
audio_url text,
created_at timestamp with time zone NOT NULL DEFAULT now(),
kind text NOT NULL DEFAULT 'chat'::text,
recipient_usernames jsonb NOT NULL DEFAULT '[]'::jsonb,
class_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
class_labels jsonb NOT NULL DEFAULT '[]'::jsonb,
share_enabled boolean NOT NULL DEFAULT false,
read_by jsonb NOT NULL DEFAULT '[]'::jsonb,
from_user text,
to_user text,
body text);

CREATE TABLE IF NOT EXISTS public.sa_parent_portal_packages (class_id text NOT NULL,
token text NOT NULL,
package jsonb NOT NULL,
enabled boolean NOT NULL DEFAULT true,
expires_at timestamp with time zone,
updated_by text,
updated_at timestamp with time zone NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS public.sa_scores (id text NOT NULL,
student_id text NOT NULL,
subject text NOT NULL,
score double precision,
level text,
updated_at timestamp with time zone DEFAULT now());

CREATE TABLE IF NOT EXISTS public.sa_shared_inbox_bootstrap (id boolean NOT NULL DEFAULT true,
token_hash text NOT NULL,
used boolean NOT NULL DEFAULT false,
created_at timestamp with time zone NOT NULL DEFAULT now(),
used_at timestamp with time zone);

CREATE TABLE IF NOT EXISTS public.sa_shared_inbox_files (id uuid NOT NULL DEFAULT gen_random_uuid(),
token_id uuid NOT NULL,
teacher_username text NOT NULL,
teacher_name text NOT NULL,
class_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
class_names jsonb NOT NULL DEFAULT '[]'::jsonb,
file_name text NOT NULL,
storage_path text NOT NULL,
mime_type text,
file_size bigint NOT NULL DEFAULT 0,
title text,
source text NOT NULL DEFAULT 'share'::text,
status text NOT NULL DEFAULT 'received'::text,
created_at timestamp with time zone NOT NULL DEFAULT now(),
updated_at timestamp with time zone NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS public.sa_shared_inbox_tokens (id uuid NOT NULL DEFAULT gen_random_uuid(),
token_hash text NOT NULL,
role text NOT NULL,
teacher_username text,
teacher_name text,
class_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
active boolean NOT NULL DEFAULT true,
created_at timestamp with time zone NOT NULL DEFAULT now(),
last_used_at timestamp with time zone,
class_names jsonb NOT NULL DEFAULT '[]'::jsonb);

CREATE TABLE IF NOT EXISTS public.sa_student_guidance (id text NOT NULL,
student_id text NOT NULL,
class_id text NOT NULL,
source_type text NOT NULL,
source_id text,
month text,
subject text,
guidance text NOT NULL DEFAULT ''::text,
homework text NOT NULL DEFAULT ''::text,
duration text,
created_by text,
created_role text,
created_at timestamp with time zone NOT NULL DEFAULT now(),
updated_at timestamp with time zone NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS public.sa_student_photo_tokens (id uuid NOT NULL DEFAULT gen_random_uuid(),
token text NOT NULL,
user_id text NOT NULL,
username text NOT NULL,
role text NOT NULL,
class_ids text[] NOT NULL DEFAULT '{}'::text[],
expires_at timestamp with time zone NOT NULL DEFAULT (now() + '12:00:00'::interval),
created_at timestamp with time zone NOT NULL DEFAULT now(),
last_used_at timestamp with time zone);

CREATE TABLE IF NOT EXISTS public.sa_students (id text NOT NULL,
first_name text NOT NULL,
last_name text NOT NULL,
code text NOT NULL,
class_id text,
father_name text,
created_at timestamp with time zone DEFAULT now(),
shad_phone text,
emergency_phone_1 text,
emergency_phone_2 text,
emergency_phone_3 text,
nationality text,
birth_date text,
photo_path text);

CREATE TABLE IF NOT EXISTS public.sa_sync_changes (seq bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
table_name text NOT NULL,
record_id text NOT NULL,
operation text NOT NULL,
changed_at timestamp with time zone NOT NULL DEFAULT now(),
scope_class_ids text[] NOT NULL DEFAULT '{}'::text[]);

CREATE TABLE IF NOT EXISTS public.sa_sync_pulse (id smallint NOT NULL DEFAULT 1,
seq bigint NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS public.sa_teacher_parent_link_permission (id boolean NOT NULL DEFAULT true,
enabled boolean NOT NULL DEFAULT false,
updated_by text,
updated_at timestamp with time zone NOT NULL DEFAULT now(),
allowed_methods text[] NOT NULL DEFAULT ARRAY['supabase'::text]);

CREATE TABLE IF NOT EXISTS public.sa_users (id text NOT NULL,
username text NOT NULL,
password text NOT NULL,
full_name text NOT NULL,
role text NOT NULL,
class_ids text[] DEFAULT '{}'::text[],
created_at timestamp with time zone DEFAULT now());

CREATE TABLE IF NOT EXISTS public.sa_weekly_schedules (id text NOT NULL,
class_id text NOT NULL,
owner text NOT NULL,
owner_name text,
updated_at text,
slots jsonb NOT NULL DEFAULT '{}'::jsonb,
created_at timestamp with time zone NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS public.teacher_entries (id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
teacher_id uuid NOT NULL,
entry_type text NOT NULL,
entry_date text NOT NULL,
student_name text,
subject text,
details text NOT NULL,
created_at timestamp with time zone NOT NULL DEFAULT now());

ALTER TABLE dastyar_private.sa_birthday_reminders ADD CONSTRAINT sa_birthday_reminders_birthday_day_check CHECK (birthday_day >= 1 AND birthday_day <= 31);

ALTER TABLE dastyar_private.sa_birthday_reminders ADD CONSTRAINT sa_birthday_reminders_birthday_month_check CHECK (birthday_month >= 1 AND birthday_month <= 12);

ALTER TABLE dastyar_private.sa_birthday_reminders ADD CONSTRAINT sa_birthday_reminders_day_offset_check CHECK (day_offset >= '-1'::integer AND day_offset <= 1);

ALTER TABLE dastyar_private.sa_birthday_reminders ADD CONSTRAINT sa_birthday_reminders_pkey PRIMARY KEY (id);

ALTER TABLE dastyar_private.sa_birthday_reminders ADD CONSTRAINT sa_birthday_reminders_teacher_student_year_key UNIQUE (teacher_username, student_id, birthday_jalali_year);

ALTER TABLE public.profiles ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.profiles ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);

ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK (role = ANY (ARRAY['manager'::text, 'teacher'::text]));

ALTER TABLE public.sa_achievements ADD CONSTRAINT sa_achievements_created_role_check CHECK (created_role = ANY (ARRAY['admin'::text, 'teacher'::text]));

ALTER TABLE public.sa_achievements ADD CONSTRAINT sa_achievements_kind_check CHECK (kind = ANY (ARRAY['recognition'::text, 'nomination'::text, 'nomination_request'::text]));

ALTER TABLE public.sa_achievements ADD CONSTRAINT sa_achievements_medal_level_check CHECK (medal_level IS NULL OR (medal_level = ANY (ARRAY['bronze'::text, 'silver'::text, 'gold'::text, 'special'::text])));

ALTER TABLE public.sa_achievements ADD CONSTRAINT sa_achievements_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_achievements ADD CONSTRAINT sa_achievements_status_check CHECK (status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'answered'::text]));

ALTER TABLE public.sa_activities ADD CONSTRAINT sa_activities_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_attendance ADD CONSTRAINT sa_attendance_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_attendance ADD CONSTRAINT sa_attendance_student_id_class_id_date_key UNIQUE (student_id, class_id, date);

ALTER TABLE public.sa_class_homework ADD CONSTRAINT sa_class_homework_items_array CHECK (jsonb_typeof(items) = 'array'::text);

ALTER TABLE public.sa_class_homework ADD CONSTRAINT sa_class_homework_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_class_homework_feedback ADD CONSTRAINT sa_class_homework_feedback_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_class_homework_feedback ADD CONSTRAINT sa_class_homework_feedback_status_check CHECK (status = ANY (ARRAY['done'::text, 'partial'::text, 'not_done'::text]));

ALTER TABLE public.sa_class_homework_feedback ADD CONSTRAINT sa_class_homework_feedback_task_id_fkey FOREIGN KEY (task_id) REFERENCES sa_class_homework(id) ON DELETE RESTRICT;

ALTER TABLE public.sa_classes ADD CONSTRAINT sa_classes_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_competencies ADD CONSTRAINT sa_competencies_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_competencies ADD CONSTRAINT sa_competencies_student_id_name_key UNIQUE (student_id, name);

ALTER TABLE public.sa_discipline ADD CONSTRAINT sa_discipline_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_documents ADD CONSTRAINT sa_documents_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_evaluations ADD CONSTRAINT sa_evaluations_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_finance ADD CONSTRAINT sa_finance_amount_check CHECK (amount > 0::numeric);

ALTER TABLE public.sa_finance ADD CONSTRAINT sa_finance_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_homework_feedback ADD CONSTRAINT sa_homework_feedback_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_homework_feedback ADD CONSTRAINT sa_homework_feedback_status_check CHECK (status = ANY (ARRAY['done'::text, 'partial'::text, 'not_done'::text]));

ALTER TABLE public.sa_homework_feedback ADD CONSTRAINT sa_homework_feedback_task_id_fkey FOREIGN KEY (task_id) REFERENCES sa_homework_tasks(id) ON DELETE RESTRICT;

ALTER TABLE public.sa_homework_tasks ADD CONSTRAINT sa_homework_tasks_guidance_id_key UNIQUE (guidance_id);

ALTER TABLE public.sa_homework_tasks ADD CONSTRAINT sa_homework_tasks_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_messages ADD CONSTRAINT sa_messages_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_parent_portal_packages ADD CONSTRAINT sa_parent_portal_packages_pkey PRIMARY KEY (class_id);

ALTER TABLE public.sa_parent_portal_packages ADD CONSTRAINT sa_parent_portal_packages_token_key UNIQUE (token);

ALTER TABLE public.sa_scores ADD CONSTRAINT sa_scores_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_scores ADD CONSTRAINT sa_scores_student_id_subject_key UNIQUE (student_id, subject);

ALTER TABLE public.sa_shared_inbox_bootstrap ADD CONSTRAINT sa_shared_inbox_bootstrap_id_check CHECK (id = true);

ALTER TABLE public.sa_shared_inbox_bootstrap ADD CONSTRAINT sa_shared_inbox_bootstrap_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_shared_inbox_files ADD CONSTRAINT sa_shared_inbox_files_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_shared_inbox_files ADD CONSTRAINT sa_shared_inbox_files_status_check CHECK (status = ANY (ARRAY['received'::text, 'opened'::text, 'printed'::text, 'deleted'::text]));

ALTER TABLE public.sa_shared_inbox_files ADD CONSTRAINT sa_shared_inbox_files_storage_path_key UNIQUE (storage_path);

ALTER TABLE public.sa_shared_inbox_files ADD CONSTRAINT sa_shared_inbox_files_token_id_fkey FOREIGN KEY (token_id) REFERENCES sa_shared_inbox_tokens(id);

ALTER TABLE public.sa_shared_inbox_tokens ADD CONSTRAINT sa_shared_inbox_tokens_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_shared_inbox_tokens ADD CONSTRAINT sa_shared_inbox_tokens_role_check CHECK (role = ANY (ARRAY['manager'::text, 'teacher'::text]));

ALTER TABLE public.sa_shared_inbox_tokens ADD CONSTRAINT sa_shared_inbox_tokens_token_hash_key UNIQUE (token_hash);

ALTER TABLE public.sa_student_guidance ADD CONSTRAINT sa_student_guidance_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_student_photo_tokens ADD CONSTRAINT sa_student_photo_tokens_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_student_photo_tokens ADD CONSTRAINT sa_student_photo_tokens_token_key UNIQUE (token);

ALTER TABLE public.sa_students ADD CONSTRAINT sa_students_class_id_fkey FOREIGN KEY (class_id) REFERENCES sa_classes(id);

ALTER TABLE public.sa_students ADD CONSTRAINT sa_students_code_key UNIQUE (code);

ALTER TABLE public.sa_students ADD CONSTRAINT sa_students_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_sync_changes ADD CONSTRAINT sa_sync_changes_operation_check CHECK (operation = ANY (ARRAY['INSERT'::text, 'UPDATE'::text, 'DELETE'::text]));

ALTER TABLE public.sa_sync_changes ADD CONSTRAINT sa_sync_changes_pkey PRIMARY KEY (seq);

ALTER TABLE public.sa_sync_pulse ADD CONSTRAINT sa_sync_pulse_id_check CHECK (id = 1);

ALTER TABLE public.sa_sync_pulse ADD CONSTRAINT sa_sync_pulse_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_teacher_parent_link_permission ADD CONSTRAINT sa_teacher_parent_link_permission_allowed_methods_check CHECK (allowed_methods <@ ARRAY['supabase'::text, 'file'::text, 'storage'::text]);

ALTER TABLE public.sa_teacher_parent_link_permission ADD CONSTRAINT sa_teacher_parent_link_permission_id_check CHECK (id = true);

ALTER TABLE public.sa_teacher_parent_link_permission ADD CONSTRAINT sa_teacher_parent_link_permission_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_users ADD CONSTRAINT sa_users_pkey PRIMARY KEY (id);

ALTER TABLE public.sa_users ADD CONSTRAINT sa_users_role_check CHECK (role = ANY (ARRAY['admin'::text, 'teacher'::text]));

ALTER TABLE public.sa_users ADD CONSTRAINT sa_users_username_key UNIQUE (username);

ALTER TABLE public.sa_weekly_schedules ADD CONSTRAINT sa_weekly_schedules_class_owner_key UNIQUE (class_id, owner);

ALTER TABLE public.sa_weekly_schedules ADD CONSTRAINT sa_weekly_schedules_pkey PRIMARY KEY (id);

ALTER TABLE public.teacher_entries ADD CONSTRAINT teacher_entries_pkey PRIMARY KEY (id);

ALTER TABLE public.teacher_entries ADD CONSTRAINT teacher_entries_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES profiles(id) ON DELETE CASCADE;

CREATE INDEX sa_achievements_class_status_idx ON public.sa_achievements USING btree (class_id, status, created_at DESC);

CREATE INDEX sa_achievements_student_date_idx ON public.sa_achievements USING btree (student_id, created_at DESC);

CREATE INDEX sa_class_homework_assigned_idx ON public.sa_class_homework USING btree (assigned_at DESC);

CREATE INDEX sa_class_homework_class_due_idx ON public.sa_class_homework USING btree (class_id, due_date DESC, assigned_at DESC);

CREATE INDEX sa_class_homework_feedback_class_idx ON public.sa_class_homework_feedback USING btree (class_id, created_at DESC);

CREATE INDEX sa_class_homework_feedback_task_idx ON public.sa_class_homework_feedback USING btree (task_id, student_id, created_at DESC);

CREATE INDEX sa_homework_feedback_student_idx ON public.sa_homework_feedback USING btree (student_id, created_at DESC);

CREATE INDEX sa_homework_feedback_task_idx ON public.sa_homework_feedback USING btree (task_id, created_at DESC);

CREATE INDEX sa_homework_tasks_class_due_idx ON public.sa_homework_tasks USING btree (class_id, due_date, active);

CREATE INDEX sa_homework_tasks_student_idx ON public.sa_homework_tasks USING btree (student_id, assigned_at DESC);

CREATE INDEX sa_messages_kind_created_at_idx ON public.sa_messages USING btree (kind, created_at DESC);

CREATE INDEX sa_student_guidance_class_source_idx ON public.sa_student_guidance USING btree (class_id, source_type, source_id);

CREATE INDEX sa_student_guidance_student_created_idx ON public.sa_student_guidance USING btree (student_id, created_at DESC);

CREATE INDEX sa_sync_changes_changed_at_idx ON public.sa_sync_changes USING btree (changed_at);

CREATE INDEX teacher_entries_teacher_created_idx ON public.teacher_entries USING btree (teacher_id, created_at DESC);

ALTER TABLE dastyar_private.sa_birthday_reminders ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_achievements ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_activities ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_attendance ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_class_homework ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_class_homework_feedback ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_classes ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_competencies ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_discipline ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_documents ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_evaluations ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_finance ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_homework_feedback ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_homework_tasks ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_messages ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_parent_portal_packages ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_scores ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_shared_inbox_bootstrap ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_shared_inbox_files ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_shared_inbox_tokens ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_student_guidance ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_student_photo_tokens ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_students ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_sync_changes ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_sync_pulse ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_teacher_parent_link_permission ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_users ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sa_weekly_schedules ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.teacher_entries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow delete messages" ON public.sa_messages AS permissive FOR DELETE TO anon, authenticated USING (true);

CREATE POLICY "Public delete teacher documents" ON storage.objects AS permissive FOR DELETE TO public USING ((bucket_id = 'teacher-documents'::text));

CREATE POLICY "Public read teacher documents" ON storage.objects AS permissive FOR SELECT TO public USING ((bucket_id = 'teacher-documents'::text));

CREATE POLICY "Public update teacher documents" ON storage.objects AS permissive FOR UPDATE TO public USING ((bucket_id = 'teacher-documents'::text));

CREATE POLICY "Public upload teacher documents" ON storage.objects AS permissive FOR INSERT TO public WITH CHECK ((bucket_id = 'teacher-documents'::text));

CREATE POLICY "school discipline access" ON public.sa_discipline AS permissive FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

CREATE POLICY "school finance access" ON public.sa_finance AS permissive FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

CREATE POLICY entries_insert_own ON public.teacher_entries AS permissive FOR INSERT TO authenticated WITH CHECK ((teacher_id = auth.uid()));

CREATE POLICY entries_manager_delete ON public.teacher_entries AS permissive FOR DELETE TO authenticated USING (is_manager());

CREATE POLICY entries_manager_update ON public.teacher_entries AS permissive FOR UPDATE TO authenticated USING (is_manager()) WITH CHECK (is_manager());

CREATE POLICY entries_read_own_or_manager ON public.teacher_entries AS permissive FOR SELECT TO authenticated USING (((teacher_id = auth.uid()) OR is_manager()));

CREATE POLICY profiles_manager_delete ON public.profiles AS permissive FOR DELETE TO authenticated USING (is_manager());

CREATE POLICY profiles_manager_insert ON public.profiles AS permissive FOR INSERT TO authenticated WITH CHECK (is_manager());

CREATE POLICY profiles_manager_update ON public.profiles AS permissive FOR UPDATE TO authenticated USING (is_manager()) WITH CHECK (is_manager());

CREATE POLICY profiles_read_self_or_manager ON public.profiles AS permissive FOR SELECT TO authenticated USING (((id = auth.uid()) OR is_manager()));

CREATE POLICY sa_activities_all ON public.sa_activities AS permissive FOR ALL TO public USING (true) WITH CHECK (true);

CREATE POLICY sa_attendance_all ON public.sa_attendance AS permissive FOR ALL TO public USING (true) WITH CHECK (true);

CREATE POLICY sa_class_homework_feedback_insert ON public.sa_class_homework_feedback AS permissive FOR INSERT TO anon, authenticated WITH CHECK (true);

CREATE POLICY sa_class_homework_feedback_read ON public.sa_class_homework_feedback AS permissive FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY sa_class_homework_insert ON public.sa_class_homework AS permissive FOR INSERT TO anon, authenticated WITH CHECK (true);

CREATE POLICY sa_class_homework_read ON public.sa_class_homework AS permissive FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY sa_class_homework_update ON public.sa_class_homework AS permissive FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

CREATE POLICY sa_classes_all ON public.sa_classes AS permissive FOR ALL TO public USING (true) WITH CHECK (true);

CREATE POLICY sa_competencies_all ON public.sa_competencies AS permissive FOR ALL TO public USING (true) WITH CHECK (true);

CREATE POLICY sa_documents_delete_app ON public.sa_documents AS permissive FOR DELETE TO anon, authenticated USING (true);

CREATE POLICY sa_documents_insert_app ON public.sa_documents AS permissive FOR INSERT TO anon, authenticated WITH CHECK (true);

CREATE POLICY sa_documents_mark_deleted_app ON public.sa_documents AS permissive FOR UPDATE TO anon, authenticated USING (true) WITH CHECK ((("left"(file_name, 20) = '__DASTYAR_DELETED__:'::text) OR (print_status = 'ready_for_pickup'::text)));

CREATE POLICY sa_documents_select_app ON public.sa_documents AS permissive FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY sa_evaluations_all ON public.sa_evaluations AS permissive FOR ALL TO public USING (true) WITH CHECK (true);

CREATE POLICY sa_homework_feedback_insert ON public.sa_homework_feedback AS permissive FOR INSERT TO anon, authenticated WITH CHECK (true);

CREATE POLICY sa_homework_feedback_read ON public.sa_homework_feedback AS permissive FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY sa_homework_tasks_insert ON public.sa_homework_tasks AS permissive FOR INSERT TO anon, authenticated WITH CHECK (true);

CREATE POLICY sa_homework_tasks_read ON public.sa_homework_tasks AS permissive FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY sa_homework_tasks_update ON public.sa_homework_tasks AS permissive FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

CREATE POLICY sa_messages_insert_app ON public.sa_messages AS permissive FOR INSERT TO anon, authenticated WITH CHECK (true);

CREATE POLICY sa_messages_select_app ON public.sa_messages AS permissive FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY sa_scores_all ON public.sa_scores AS permissive FOR ALL TO public USING (true) WITH CHECK (true);

CREATE POLICY sa_student_guidance_app_access ON public.sa_student_guidance AS permissive FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

CREATE POLICY sa_students_all ON public.sa_students AS permissive FOR ALL TO public USING (true) WITH CHECK (true);

CREATE POLICY sa_sync_pulse_read_signal ON public.sa_sync_pulse AS permissive FOR SELECT TO anon, authenticated USING ((id = 1));

CREATE POLICY sa_users_all ON public.sa_users AS permissive FOR ALL TO public USING (true) WITH CHECK (true);

CREATE POLICY sa_weekly_schedules_app_all ON public.sa_weekly_schedules AS permissive FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

CREATE POLICY teacher_documents_delete_app ON storage.objects AS permissive FOR DELETE TO anon, authenticated USING ((bucket_id = 'teacher-documents'::text));

CREATE POLICY teacher_documents_read_app ON storage.objects AS permissive FOR SELECT TO anon, authenticated USING ((bucket_id = 'teacher-documents'::text));

CREATE POLICY teacher_documents_upload_app ON storage.objects AS permissive FOR INSERT TO anon, authenticated WITH CHECK ((bucket_id = 'teacher-documents'::text));

CREATE OR REPLACE FUNCTION public.bump_sa_sync_pulse()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  INSERT INTO public.sa_sync_pulse (id, seq)
  VALUES (1, NEW.seq)
  ON CONFLICT (id) DO UPDATE
    SET seq = GREATEST(public.sa_sync_pulse.seq, EXCLUDED.seq);
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.capture_sa_sync_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_row jsonb;
  v_record_id text;
  v_class_id text;
  v_student_id text;
  v_scope_class_ids text[] := ARRAY[]::text[];
BEGIN
  PERFORM pg_advisory_xact_lock(731927, 20261205);

  IF TG_OP = 'DELETE' THEN
    v_row := to_jsonb(OLD);
  ELSE
    v_row := to_jsonb(NEW);
    IF TG_OP = 'UPDATE' AND to_jsonb(OLD) IS NOT DISTINCT FROM v_row THEN
      RETURN NEW;
    END IF;
  END IF;

  v_record_id := v_row ->> TG_ARGV[0];

  IF v_record_id IS NOT NULL THEN
    IF jsonb_typeof(v_row -> 'class_ids') = 'array' THEN
      SELECT COALESCE(array_agg(DISTINCT value), ARRAY[]::text[])
        INTO v_scope_class_ids
      FROM jsonb_array_elements_text(v_row -> 'class_ids') AS x(value)
      WHERE NULLIF(value, '') IS NOT NULL;
    END IF;

    v_class_id := NULLIF(v_row ->> 'class_id', '');
    IF v_class_id IS NOT NULL THEN
      v_scope_class_ids := array_append(v_scope_class_ids, v_class_id);
    END IF;

    IF TG_TABLE_NAME = 'sa_classes' THEN
      v_scope_class_ids := array_append(v_scope_class_ids, v_record_id);
    END IF;

    v_student_id := NULLIF(v_row ->> 'student_id', '');
    IF v_student_id IS NOT NULL THEN
      SELECT s.class_id
        INTO v_class_id
      FROM public.sa_students AS s
      WHERE s.id = v_student_id
      LIMIT 1;
      IF v_class_id IS NOT NULL THEN
        v_scope_class_ids := array_append(v_scope_class_ids, v_class_id);
      END IF;
    END IF;

    SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::text[])
      INTO v_scope_class_ids
    FROM unnest(v_scope_class_ids) AS u(x)
    WHERE NULLIF(x, '') IS NOT NULL;

    INSERT INTO public.sa_sync_changes
      (table_name, record_id, operation, scope_class_ids)
    VALUES
      (TG_TABLE_NAME, v_record_id, TG_OP, v_scope_class_ids);
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.consume_sa_shared_inbox_bootstrap(p_bootstrap_hash text, p_new_token_hash text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update public.sa_shared_inbox_bootstrap
     set used = true, used_at = now()
   where id = true
     and token_hash = p_bootstrap_hash
     and used = false;

  if not found then
    return false;
  end if;

  insert into public.sa_shared_inbox_tokens (token_hash, role, teacher_username, teacher_name)
  values (p_new_token_hash, 'manager', 'manager', 'مدیر');

  return true;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.dastyar_parent_portal_authorized(p_class_id text, p_username text, p_password text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare v_user jsonb; v_role text; v_classes jsonb; v_permission boolean;
begin
  if coalesce(trim(p_class_id),'') = '' or coalesce(trim(p_username),'') = '' or coalesce(p_password,'') = '' then
    return false;
  end if;
  select to_jsonb(u) into v_user
  from public.sa_users u
  where lower(trim(coalesce(u.username,''))) = lower(trim(p_username))
     or lower(trim(coalesce(u.full_name,''))) = lower(trim(p_username))
  order by case when lower(trim(coalesce(u.username,''))) = lower(trim(p_username)) then 0 else 1 end
  limit 1;
  if v_user is null or coalesce(v_user->>'password','') <> p_password then return false; end if;
  v_role := lower(coalesce(v_user->>'role',''));
  if v_role in ('admin','manager') then return true; end if;
  if v_role <> 'teacher' then return false; end if;
  select enabled into v_permission from public.sa_teacher_parent_link_permission where id=true;
  if not coalesce(v_permission,false) then return false; end if;
  v_classes := v_user->'class_ids';
  if jsonb_typeof(v_classes) = 'array' then
    return exists (select 1 from jsonb_array_elements_text(v_classes) as c(value) where c.value = p_class_id);
  end if;
  return p_class_id = any(regexp_split_to_array(translate(coalesce(v_user->>'class_ids',''), '[]" ', ''), '[,;]'));
end;
$function$
;

CREATE OR REPLACE FUNCTION public.get_parent_portal_package(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
                                                                                                                                                                                                                                                                         declare
                                                                                                                                                                                                                                                                           v_row public.sa_parent_portal_packages%rowtype;
                                                                                                                                                                                                                                                                           begin
                                                                                                                                                                                                                                                                             select * into v_row
                                                                                                                                                                                                                                                                               from public.sa_parent_portal_packages
                                                                                                                                                                                                                                                                                 where token = p_token
                                                                                                                                                                                                                                                                                   limit 1;

                                                                                                                                                                                                                                                                                     if not found or not v_row.enabled or (v_row.expires_at is not null and v_row.expires_at <= now()) then
                                                                                                                                                                                                                                                                                         return null;
                                                                                                                                                                                                                                                                                           end if;

                                                                                                                                                                                                                                                                                             return jsonb_build_object('package',v_row.package,'expires_at',v_row.expires_at,'enabled',true);
                                                                                                                                                                                                                                                                                             end;
                                                                                                                                                                                                                                                                                             $function$
;

CREATE OR REPLACE FUNCTION public.get_parent_portal_package_mode(p_class_id text, p_username text, p_password text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_mode text;
begin
  if not public.dastyar_parent_portal_authorized(p_class_id, p_username, p_password) then
    raise exception 'اجازه بررسی وضعیت پرونده اولیا برای این کلاس را ندارید.' using errcode = '42501';
  end if;

  select p.package->>'login_mode'
    into v_mode
    from public.sa_parent_portal_packages p
   where p.class_id = p_class_id
     and p.enabled = true
     and (p.expires_at is null or p.expires_at > now())
   limit 1;

  if not found then
    return jsonb_build_object('exists', false, 'reason', 'no_active_package');
  end if;

  return jsonb_build_object('exists', true, 'login_mode', v_mode);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.get_sa_sync_changes(p_after bigint DEFAULT 0, p_limit integer DEFAULT 500)
 RETURNS TABLE(seq bigint, table_name text, record_id text, operation text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT c.seq, c.table_name, c.record_id, c.operation
  FROM public.sa_sync_changes AS c
  WHERE c.seq > COALESCE(p_after, 0)
  ORDER BY c.seq
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 500), 1), 500);
$function$
;

CREATE OR REPLACE FUNCTION public.get_sa_sync_changes(p_token text, p_after bigint DEFAULT 0, p_limit integer DEFAULT 500)
 RETURNS TABLE(seq bigint, table_name text, record_id text, operation text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_role text;
  v_user_id text;
  v_class_ids text[];
BEGIN
  IF NULLIF(p_token, '') IS NULL THEN
    RAISE EXCEPTION 'SYNC_AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;

  SELECT lower(t.role), t.user_id, COALESCE(t.class_ids, ARRAY[]::text[])
    INTO v_role, v_user_id, v_class_ids
  FROM public.sa_student_photo_tokens AS t
  WHERE t.token = p_token
    AND t.expires_at > now()
  ORDER BY t.created_at DESC
  LIMIT 1;

  IF v_role IS NULL OR v_role NOT IN ('admin', 'manager', 'teacher') THEN
    RAISE EXCEPTION 'SYNC_AUTH_INVALID_OR_EXPIRED' USING ERRCODE = '28000';
  END IF;

  RETURN QUERY
  SELECT c.seq, c.table_name, c.record_id, c.operation
  FROM public.sa_sync_changes AS c
  WHERE c.seq > COALESCE(p_after, 0)
    AND (
      v_role IN ('admin', 'manager')
      OR (v_role = 'teacher' AND c.scope_class_ids && v_class_ids)
      OR (v_role = 'teacher' AND c.table_name = 'sa_users' AND c.record_id = v_user_id)
    )
  ORDER BY c.seq
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 500), 1), 500);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.get_teacher_parent_link_permission(p_username text, p_password text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user record;
  v_enabled boolean;
  v_methods text[];
begin
  if coalesce(trim(p_username),'') = '' or coalesce(p_password,'') = '' then
    raise exception 'ابتدا وارد برنامه شوید.' using errcode='42501';
  end if;

  select id, role, password, username into v_user
  from public.sa_users
  where lower(trim(coalesce(username,''))) = lower(trim(p_username))
     or lower(trim(coalesce(full_name,''))) = lower(trim(p_username))
  order by case when lower(trim(coalesce(username,''))) = lower(trim(p_username)) then 0 else 1 end
  limit 1;

  if v_user.id is null or coalesce(v_user.password,'') <> p_password
     or lower(coalesce(v_user.role,'')) not in ('admin','manager','teacher') then
    raise exception 'حساب کاربری معتبر نیست.' using errcode='42501';
  end if;

  select enabled, allowed_methods into v_enabled, v_methods
  from public.sa_teacher_parent_link_permission
  where id=true;

  return jsonb_build_object(
    'enabled', coalesce(v_enabled,false),
    'allowed_methods', coalesce(v_methods,array['supabase']::text[])
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.is_manager()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'manager'
  );
$function$
;

CREATE OR REPLACE FUNCTION public.issue_sa_student_photo_token(p_username text, p_password text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user public.sa_users%rowtype;
  v_token text;
  v_class_ids text[];
BEGIN
  IF COALESCE(length(p_username), 0) = 0 OR COALESCE(length(p_password), 0) = 0 THEN
    RAISE EXCEPTION 'ورود نامعتبر است';
  END IF;

  SELECT *
    INTO v_user
  FROM public.sa_users
  WHERE lower(trim(username)) = lower(trim(p_username))
     OR lower(trim(full_name)) = lower(trim(p_username))
  LIMIT 1;

  IF NOT FOUND
     OR COALESCE(v_user.password, '') <> p_password
     OR lower(COALESCE(v_user.role, '')) NOT IN ('admin', 'manager', 'teacher') THEN
    RAISE EXCEPTION 'ورود نامعتبر است';
  END IF;

  v_class_ids := COALESCE(v_user.class_ids, ARRAY[]::text[]);

  -- Match the frontend's myClasses() fallback exactly:
  -- use the explicit class_ids when at least one still exists; otherwise resolve
  -- assigned classes by exact username/full-name equality (case/space normalized).
  IF lower(v_user.role) = 'teacher'
     AND NOT EXISTS (
       SELECT 1
       FROM public.sa_classes AS c
       WHERE c.id = ANY(v_class_ids)
     ) THEN
    SELECT COALESCE(array_agg(DISTINCT c.id), ARRAY[]::text[])
      INTO v_class_ids
    FROM public.sa_classes AS c
    WHERE (
      NULLIF(trim(v_user.username), '') IS NOT NULL
      AND lower(trim(COALESCE(c.teacher_user, ''))) = lower(trim(v_user.username))
    ) OR (
      NULLIF(trim(v_user.full_name), '') IS NOT NULL
      AND lower(trim(COALESCE(c.teacher_name, ''))) = lower(trim(v_user.full_name))
    );
  END IF;

  v_token := replace(pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text, '-', '');

  INSERT INTO public.sa_student_photo_tokens
    (token, user_id, username, role, class_ids, expires_at)
  VALUES
    (v_token, v_user.id, v_user.username, lower(v_user.role), v_class_ids, now() + interval '12 hours');

  RETURN v_token;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.publish_parent_portal_package(p_class_id text, p_username text, p_password text, p_duration_hours integer, p_package jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
                                                                                                                         declare
                                                                                                                           v_token text;
                                                                                                                             v_expiry timestamptz;
                                                                                                                             begin
                                                                                                                               if not public.dastyar_parent_portal_authorized(p_class_id,p_username,p_password) then
                                                                                                                                   raise exception 'اجازه انتشار لینک برای این کلاس را ندارید.' using errcode = '42501';
                                                                                                                                     end if;
                                                                                                                                       if p_duration_hours is null or p_duration_hours < 0 or p_duration_hours > 8760 then
                                                                                                                                           raise exception 'مدت اعتبار لینک نامعتبر است.' using errcode = '22023';
                                                                                                                                             end if;
                                                                                                                                               if p_package is null or jsonb_typeof(p_package) <> 'object' or jsonb_typeof(p_package->'records') <> 'array' then
                                                                                                                                                   raise exception 'بسته پرونده معتبر نیست.' using errcode = '22023';
                                                                                                                                                     end if;
                                                                                                                                                       if octet_length(p_package::text) > 15728640 then
                                                                                                                                                           raise exception 'حجم بسته پرونده بیش از حد مجاز (۱۵ مگابایت) است.' using errcode = '22001';
                                                                                                                                                             end if;

                                                                                                                                                               v_expiry := case when p_duration_hours = 0 then null else now() + make_interval(hours => p_duration_hours) end;
                                                                                                                                                                 select token into v_token from public.sa_parent_portal_packages where class_id = p_class_id;
                                                                                                                                                                   if v_token is null then
                                                                                                                                                                       v_token := lower(encode(gen_random_bytes(9),'hex'));
                                                                                                                                                                         end if;

                                                                                                                                                                           insert into public.sa_parent_portal_packages(class_id,token,package,enabled,expires_at,updated_by,updated_at)
                                                                                                                                                                             values (p_class_id,v_token,p_package,true,v_expiry,p_username,now())
                                                                                                                                                                               on conflict (class_id) do update set
                                                                                                                                                                                   package = excluded.package,
                                                                                                                                                                                       enabled = true,
                                                                                                                                                                                           expires_at = excluded.expires_at,
                                                                                                                                                                                               updated_by = excluded.updated_by,
                                                                                                                                                                                                   updated_at = now();

                                                                                                                                                                                                     return jsonb_build_object('token',v_token,'enabled',true,'expires_at',v_expiry);
                                                                                                                                                                                                     end;
                                                                                                                                                                                                     $function$
;

CREATE OR REPLACE FUNCTION public.refresh_parent_portal_package(p_class_id text, p_username text, p_password text, p_package jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare
  v_count integer := 0;
  v_existing_mode text;
begin
  if not public.dastyar_parent_portal_authorized(p_class_id, p_username, p_password) then
    raise exception 'اجازه به‌روزرسانی پرونده اولیا برای این کلاس را ندارید.' using errcode = '42501';
  end if;

  if p_package is null
     or jsonb_typeof(p_package) <> 'object'
     or jsonb_typeof(p_package->'records') <> 'array' then
    raise exception 'بسته پرونده معتبر نیست.' using errcode = '22023';
  end if;

  if octet_length(p_package::text) > 15728640 then
    raise exception 'حجم بسته پرونده بیش از حد مجاز (۱۵ مگابایت) است.' using errcode = '22001';
  end if;

  select package->>'login_mode'
    into v_existing_mode
    from public.sa_parent_portal_packages
   where class_id = p_class_id
     and enabled = true;

  if not found then
    return jsonb_build_object('updated', false, 'reason', 'no_active_package');
  end if;

  if v_existing_mode is distinct from (p_package->>'login_mode') then
    return jsonb_build_object('updated', false, 'reason', 'mode_mismatch');
  end if;

  update public.sa_parent_portal_packages
     set package = p_package,
         updated_by = p_username,
         updated_at = now()
   where class_id = p_class_id
     and enabled = true;

  get diagnostics v_count = row_count;

  return jsonb_build_object('updated', v_count > 0, 'records', v_count);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.rotate_sa_shared_inbox_teacher_token(p_token_hash text, p_teacher_username text, p_teacher_name text, p_class_ids jsonb, p_class_names jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  new_id uuid;
begin
  update public.sa_shared_inbox_tokens
     set active = false
   where role = 'teacher'
     and teacher_username = p_teacher_username
     and active = true;

  insert into public.sa_shared_inbox_tokens
    (token_hash, role, teacher_username, teacher_name, class_ids, class_names, active)
  values
    (p_token_hash, 'teacher', p_teacher_username, p_teacher_name,
     coalesce(p_class_ids, '[]'::jsonb), coalesce(p_class_names, '[]'::jsonb), true)
  returning id into new_id;

  return new_id;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.sa_achievements_auth(p_username text, p_password text)
 RETURNS sa_users
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_user public.sa_users;
begin
  select * into v_user from public.sa_users
  where lower(trim(username))=lower(trim(coalesce(p_username,'')))
    and password=coalesce(p_password,'')
  limit 1;
  if v_user.id is null then raise exception 'اعتبار ورود معتبر نیست'; end if;
  return v_user;
end; $function$
;

CREATE OR REPLACE FUNCTION public.sa_achievements_delete(p_username text, p_password text, p_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user public.sa_users;
  v_row public.sa_achievements;
begin
  v_user := public.sa_achievements_auth(p_username, p_password);
  if v_user.role <> 'admin' then
    raise exception 'حذف کامل تشویق فقط در اختیار مدیر است';
  end if;

  delete from public.sa_achievements
  where id = p_id
  returning * into v_row;

  if v_row.id is null then
    raise exception 'درخواست تشویق یافت نشد';
  end if;

  return jsonb_build_object(
    'deleted', true,
    'id', v_row.id,
    'student_id', v_row.student_id,
    'class_id', v_row.class_id
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.sa_achievements_list(p_username text, p_password text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_user public.sa_users; v_rows jsonb;
begin
  v_user:=public.sa_achievements_auth(p_username,p_password);
  if v_user.role='admin' then
    select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc),'[]'::jsonb) into v_rows from public.sa_achievements a;
  else
    select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc),'[]'::jsonb) into v_rows
    from public.sa_achievements a
    where a.class_id=any(coalesce(v_user.class_ids,'{}'::text[]))
       or exists(select 1 from public.sa_classes c where c.id=a.class_id and (lower(coalesce(c.teacher_user,''))=lower(v_user.username) or lower(coalesce(c.teacher_name,''))=lower(v_user.full_name)))
       or a.target_teacher_username=v_user.username;
  end if;
  return v_rows;
end; $function$
;

CREATE OR REPLACE FUNCTION public.sa_achievements_manager_hide(p_username text, p_password text, p_id text, p_hidden boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user public.sa_users;
  v_row public.sa_achievements;
begin
  v_user := public.sa_achievements_auth(p_username, p_password);
  if v_user.role <> 'admin' then
    raise exception 'پنهان‌کردن از فهرست فقط در اختیار مدیر است';
  end if;

  update public.sa_achievements
  set manager_hidden = coalesce(p_hidden, true),
      manager_hidden_by = case when coalesce(p_hidden, true) then coalesce(v_user.full_name, v_user.username) else null end,
      manager_hidden_at = case when coalesce(p_hidden, true) then now() else null end,
      updated_at = now()
  where id = p_id
  returning * into v_row;

  if v_row.id is null then
    raise exception 'درخواست تشویق یافت نشد';
  end if;
  return to_jsonb(v_row);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.sa_achievements_review(p_username text, p_password text, p_id text, p_status text, p_decision_text text, p_award_type text, p_medal_level text, p_medal_image_url text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_user public.sa_users; v_row public.sa_achievements;
begin
  v_user:=public.sa_achievements_auth(p_username,p_password);
  if v_user.role<>'admin' then raise exception 'بررسی و تأیید فقط در اختیار مدیر است'; end if;
  if p_status not in ('approved','rejected','answered') then raise exception 'وضعیت تصمیم معتبر نیست'; end if;
  if p_medal_level is not null and p_medal_level not in ('bronze','silver','gold','special') then raise exception 'درجه نشان معتبر نیست'; end if;
  update public.sa_achievements set status=p_status,
    reviewed_by=coalesce(v_user.full_name,v_user.username), reviewed_at=now(),
    decision_text=nullif(p_decision_text,''), award_type=nullif(p_award_type,''),
    medal_level=nullif(p_medal_level,''), medal_image_url=nullif(p_medal_image_url,''),
    updated_at=now()
  where id=p_id returning * into v_row;
  if v_row.id is null then raise exception 'درخواست یافت نشد'; end if;
  return to_jsonb(v_row);
end; $function$
;

CREATE OR REPLACE FUNCTION public.sa_achievements_save(p_username text, p_password text, p_record jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_user public.sa_users; v_student public.sa_students; v_class public.sa_classes; v_row public.sa_achievements;
declare v_kind text; v_class_id text; v_student_id text; v_id text;
begin
  v_user:=public.sa_achievements_auth(p_username,p_password);
  v_kind:=coalesce(p_record->>'kind','recognition');
  v_class_id:=coalesce(p_record->>'class_id','');
  v_student_id:=coalesce(p_record->>'student_id','');
  v_id:=coalesce(nullif(p_record->>'id',''),gen_random_uuid()::text);
  if v_kind not in ('recognition','nomination','nomination_request') then raise exception 'نوع درخواست معتبر نیست'; end if;
  select * into v_student from public.sa_students where id=v_student_id and class_id=v_class_id;
  if v_student.id is null then raise exception 'دانش‌آموز در کلاس انتخاب‌شده یافت نشد'; end if;
  select * into v_class from public.sa_classes where id=v_class_id;
  if v_class.id is null then raise exception 'کلاس معتبر نیست'; end if;
  if v_user.role='teacher' then
    if v_kind='nomination_request' then raise exception 'معلم نمی‌تواند درخواست مدیر ثبت کند'; end if;
    if not (v_class_id=any(coalesce(v_user.class_ids,'{}'::text[])) or lower(coalesce(v_class.teacher_user,''))=lower(v_user.username) or lower(coalesce(v_class.teacher_name,''))=lower(v_user.full_name)) then
      raise exception 'دسترسی به این کلاس مجاز نیست';
    end if;
  elsif v_user.role<>'admin' then raise exception 'نقش کاربر مجاز نیست';
  end if;
  insert into public.sa_achievements(
    id,student_id,class_id,kind,status,title,category,reason,source_section,source_record_id,date,
    created_by,created_by_username,created_role,target_teacher_username
  ) values (
    v_id,v_student_id,v_class_id,v_kind,'pending',
    coalesce(nullif(p_record->>'title',''),'ثبت تشویق'),
    nullif(p_record->>'category',''),coalesce(nullif(p_record->>'reason',''),''),
    nullif(p_record->>'source_section',''),nullif(p_record->>'source_record_id',''),coalesce(nullif(p_record->>'date',''),to_char(current_date,'YYYY-MM-DD')),
    coalesce(v_user.full_name,v_user.username),v_user.username,v_user.role,
    case when v_kind='nomination_request' then coalesce(nullif(p_record->>'target_teacher_username',''),v_class.teacher_user) else null end
  ) on conflict(id) do nothing returning * into v_row;
  if v_row.id is null then
    select * into v_row from public.sa_achievements where id=v_id;
    if v_row.id is null or v_row.created_by_username<>v_user.username then
      raise exception 'شناسه ثبت قبلی متعلق به این کاربر نیست';
    end if;
  end if;
  return to_jsonb(v_row);
end; $function$
;

CREATE OR REPLACE FUNCTION public.sa_birthday_reminders_dismiss(p_username text, p_password text, p_ids text[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
  v_rows integer := 0;
begin
  if not exists (
    select 1 from public.sa_users u
    where u.username = p_username and u.password = p_password and u.role = 'teacher'
  ) then
    raise exception 'اطلاعات ورود معلم معتبر نیست';
  end if;
  update dastyar_private.sa_birthday_reminders r
     set dismissed_at = now(), updated_at = now()
   where r.teacher_username = p_username
     and r.id = any(coalesce(p_ids, array[]::text[]))
     and r.dismissed_at is null;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.sa_birthday_reminders_list(p_username text, p_password text)
 RETURNS TABLE(id text, student_id text, class_id text, birthday_jalali_year integer, birthday_month integer, birthday_day integer, day_offset smallint, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
begin
  if not exists (
    select 1 from public.sa_users u
    where u.username = p_username and u.password = p_password and u.role = 'teacher'
  ) then
    raise exception 'اطلاعات ورود معلم معتبر نیست';
  end if;
  return query
    select r.id, r.student_id, r.class_id, r.birthday_jalali_year,
           r.birthday_month, r.birthday_day, r.day_offset, r.created_at
    from dastyar_private.sa_birthday_reminders r
    where r.teacher_username = p_username and r.dismissed_at is null
    order by r.created_at desc;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.sa_generate_daily_birthday_reminders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
  v_rows integer := 0;
begin
  with local_day as (
    select (now() at time zone 'Asia/Tehran')::date as d
  ),
  target_days as (
    select -1::smallint as day_offset, p.jy, p.jm, p.jd
      from local_day l cross join lateral public.sa_gregorian_to_jalali_parts(l.d - 1) p
    union all
    select 0::smallint, p.jy, p.jm, p.jd
      from local_day l cross join lateral public.sa_gregorian_to_jalali_parts(l.d) p
    union all
    select 1::smallint, p.jy, p.jm, p.jd
      from local_day l cross join lateral public.sa_gregorian_to_jalali_parts(l.d + 1) p
  ),
  normalized_students as (
    select
      s.id as student_id,
      s.class_id,
      translate(btrim(coalesce(s.birth_date,'')),
        '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩',
        '01234567890123456789') as birth_digits
    from public.sa_students s
    where s.class_id is not null
      and btrim(coalesce(s.birth_date,'')) <> ''
  ),
  parsed_students as (
    select
      n.student_id,
      n.class_id,
      substring(regexp_replace(n.birth_digits, '[^0-9]', '', 'g') from 1 for 4)::integer as birth_year,
      substring(regexp_replace(n.birth_digits, '[^0-9]', '', 'g') from 5 for 2)::integer as birth_month,
      substring(regexp_replace(n.birth_digits, '[^0-9]', '', 'g') from 7 for 2)::integer as birth_day
    from normalized_students n
    where length(regexp_replace(n.birth_digits, '[^0-9]', '', 'g')) = 8
  ),
  matched as (
    select
      u.username as teacher_username,
      s.student_id,
      s.class_id,
      t.jy as birthday_jalali_year,
      s.birth_month as birthday_month,
      s.birth_day as birthday_day,
      t.day_offset
    from parsed_students s
    join public.sa_classes c on c.id = s.class_id
    join public.sa_users u
      on u.role = 'teacher'
     and (
       s.class_id = any(coalesce(u.class_ids, array[]::text[]))
       or c.teacher_user = u.username
     )
    join target_days t
      on t.jm = s.birth_month
     and t.jd = s.birth_day
    where s.birth_month between 1 and 12
      and s.birth_day between 1 and 31
  )
  insert into dastyar_private.sa_birthday_reminders as existing (
    id, teacher_username, student_id, class_id,
    birthday_jalali_year, birthday_month, birthday_day,
    day_offset, created_at, updated_at
  )
  select
    md5(m.teacher_username || '|' || m.student_id || '|' || m.birthday_jalali_year::text),
    m.teacher_username, m.student_id, m.class_id,
    m.birthday_jalali_year, m.birthday_month, m.birthday_day,
    m.day_offset, now(), now()
  from matched m
  on conflict (teacher_username, student_id, birthday_jalali_year)
  do update set
    class_id = excluded.class_id,
    birthday_month = excluded.birthday_month,
    birthday_day = excluded.birthday_day,
    day_offset = excluded.day_offset,
    updated_at = now()
  where existing.dismissed_at is null;

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.sa_gregorian_to_jalali_parts(p_date date)
 RETURNS TABLE(jy integer, jm integer, jd integer)
 LANGUAGE plpgsql
 IMMUTABLE STRICT
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
  gy integer := extract(year from p_date)::integer;
  gm integer := extract(month from p_date)::integer;
  gd integer := extract(day from p_date)::integer;
  g_d_m integer[] := array[0,31,59,90,120,151,181,212,243,273,304,334];
  gy2 integer;
  days integer;
begin
  gy2 := case when gm > 2 then gy + 1 else gy end;
  days := 355666 + (365 * gy)
    + ((gy2 + 3) / 4)
    - ((gy2 + 99) / 100)
    + ((gy2 + 399) / 400)
    + gd + g_d_m[gm];

  jy := -1595 + 33 * (days / 12053);
  days := days % 12053;
  jy := jy + 4 * (days / 1461);
  days := days % 1461;

  if days > 365 then
    jy := jy + ((days - 1) / 365);
    days := (days - 1) % 365;
  end if;

  if days < 186 then
    jm := 1 + (days / 31);
    jd := 1 + (days % 31);
  else
    jm := 7 + ((days - 186) / 30);
    jd := 1 + ((days - 186) % 30);
  end if;
  return next;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.sa_sync_homework_task_from_guidance()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_homework text := btrim(coalesce(new.homework, ''));
begin
  if tg_op = 'UPDATE' and v_homework = '' then
    update public.sa_homework_tasks
       set active = false, updated_at = now()
     where guidance_id = new.id and active = true;
    return new;
  end if;

  if v_homework <> '' then
    insert into public.sa_homework_tasks (
      guidance_id, student_id, class_id, source_type, source_id,
      subject, homework, guidance, duration, assigned_by, assigned_role,
      assigned_at, due_date, active, updated_at
    )
    values (
      new.id, new.student_id, new.class_id, new.source_type, new.source_id,
      new.subject, v_homework, coalesce(new.guidance, ''), coalesce(new.duration, ''),
      coalesce(new.created_by, ''), coalesce(new.created_role, ''),
      coalesce(new.created_at, now()),
      (coalesce(new.created_at, now()) at time zone 'Asia/Tehran')::date + 1,
      true, now()
    )
    on conflict (guidance_id) do update set
      student_id = excluded.student_id,
      class_id = excluded.class_id,
      source_type = excluded.source_type,
      source_id = excluded.source_id,
      subject = excluded.subject,
      homework = excluded.homework,
      guidance = excluded.guidance,
      duration = excluded.duration,
      assigned_by = excluded.assigned_by,
      assigned_role = excluded.assigned_role,
      active = public.sa_homework_tasks.active,
      completed_at = public.sa_homework_tasks.completed_at,
      completed_by = public.sa_homework_tasks.completed_by,
      completed_role = public.sa_homework_tasks.completed_role,
      updated_at = now();
  end if;
  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.set_parent_portal_access(p_class_id text, p_username text, p_password text, p_enabled boolean, p_duration_hours integer DEFAULT 24)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
                                                                                                                                                                                                               declare
                                                                                                                                                                                                                 v_token text;
                                                                                                                                                                                                                   v_expiry timestamptz;
                                                                                                                                                                                                                   begin
                                                                                                                                                                                                                     if not public.dastyar_parent_portal_authorized(p_class_id,p_username,p_password) then
                                                                                                                                                                                                                         raise exception 'اجازه مدیریت لینک این کلاس را ندارید.' using errcode = '42501';
                                                                                                                                                                                                                           end if;
                                                                                                                                                                                                                             if p_duration_hours is null or p_duration_hours < 0 or p_duration_hours > 8760 then
                                                                                                                                                                                                                                 raise exception 'مدت اعتبار لینک نامعتبر است.' using errcode = '22023';
                                                                                                                                                                                                                                   end if;

                                                                                                                                                                                                                                     v_expiry := case when coalesce(p_enabled,false) and p_duration_hours > 0 then now() + make_interval(hours => p_duration_hours) else null end;
                                                                                                                                                                                                                                       update public.sa_parent_portal_packages
                                                                                                                                                                                                                                         set enabled = coalesce(p_enabled,false),
                                                                                                                                                                                                                                               expires_at = case when coalesce(p_enabled,false) then v_expiry else expires_at end,
                                                                                                                                                                                                                                                     updated_by = p_username,
                                                                                                                                                                                                                                                           updated_at = now()
                                                                                                                                                                                                                                                             where class_id = p_class_id
                                                                                                                                                                                                                                                               returning token into v_token;

                                                                                                                                                                                                                                                                 if v_token is null then
                                                                                                                                                                                                                                                                     raise exception 'برای این کلاس هنوز لینکی ساخته نشده است.' using errcode = 'P0002';
                                                                                                                                                                                                                                                                       end if;
                                                                                                                                                                                                                                                                         return jsonb_build_object('token',v_token,'enabled',coalesce(p_enabled,false),'expires_at',case when coalesce(p_enabled,false) then v_expiry else null end);
                                                                                                                                                                                                                                                                         end;
                                                                                                                                                                                                                                                                         $function$
;

CREATE OR REPLACE FUNCTION public.set_teacher_parent_link_permission(p_username text, p_password text, p_enabled boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_user record; v_enabled boolean;
begin
  if coalesce(trim(p_username),'') = '' or coalesce(p_password,'') = '' then
    raise exception 'اطلاعات مدیر معتبر نیست.' using errcode='42501';
  end if;
  select id, role, password, username, full_name into v_user
  from public.sa_users
  where lower(trim(coalesce(username,''))) = lower(trim(p_username))
     or lower(trim(coalesce(full_name,''))) = lower(trim(p_username))
  order by case when lower(trim(coalesce(username,''))) = lower(trim(p_username)) then 0 else 1 end
  limit 1;
  if v_user.id is null or coalesce(v_user.password,'') <> p_password
     or lower(coalesce(v_user.role,'')) not in ('admin','manager') then
    raise exception 'فقط مدیر مجاز به تغییر این دسترسی است.' using errcode='42501';
  end if;
  insert into public.sa_teacher_parent_link_permission(id, enabled, updated_by, updated_at)
  values (true, coalesce(p_enabled,false), v_user.username, now())
  on conflict (id) do update
    set enabled=excluded.enabled, updated_by=excluded.updated_by, updated_at=now()
  returning enabled into v_enabled;
  return jsonb_build_object('enabled',v_enabled,'updated_at',now());
end;
$function$
;

CREATE OR REPLACE FUNCTION public.set_teacher_parent_portal_methods(p_username text, p_password text, p_methods text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user record;
  v_methods text[];
begin
  if coalesce(trim(p_username),'') = '' or coalesce(p_password,'') = '' then
    raise exception 'اطلاعات مدیر معتبر نیست.' using errcode='42501';
  end if;

  select id, role, password, username, full_name into v_user
  from public.sa_users
  where lower(trim(coalesce(username,''))) = lower(trim(p_username))
     or lower(trim(coalesce(full_name,''))) = lower(trim(p_username))
  order by case when lower(trim(coalesce(username,''))) = lower(trim(p_username)) then 0 else 1 end
  limit 1;

  if v_user.id is null or coalesce(v_user.password,'') <> p_password
     or lower(coalesce(v_user.role,'')) not in ('admin','manager') then
    raise exception 'فقط مدیر مجاز به تغییر روش‌های پرونده اولیا است.' using errcode='42501';
  end if;

  if exists (
    select 1
    from unnest(coalesce(p_methods,array[]::text[])) as method_name
    where method_name not in ('supabase','file','storage')
  ) then
    raise exception 'روش انتخاب‌شده معتبر نیست.' using errcode='22023';
  end if;

  select coalesce(array_agg(distinct method_name order by method_name),array[]::text[])
    into v_methods
  from unnest(coalesce(p_methods,array[]::text[])) as method_name;

  insert into public.sa_teacher_parent_link_permission
    (id, enabled, allowed_methods, updated_by, updated_at)
  values
    (true, false, v_methods, v_user.username, now())
  on conflict (id) do update
    set allowed_methods=excluded.allowed_methods,
        updated_by=excluded.updated_by,
        updated_at=now();

  return jsonb_build_object('allowed_methods',v_methods,'updated_at',now());
end;
$function$
;

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_achievements FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_activities FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_attendance FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_class_homework FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_class_homework_feedback FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_classes FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_competencies FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_discipline FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_documents FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_evaluations FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_finance FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_homework_feedback FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_homework_tasks FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_messages FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_parent_portal_packages FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('class_id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_scores FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_shared_inbox_files FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_student_guidance FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_students FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_teacher_parent_link_permission FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_users FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER dastyar_sync_capture AFTER INSERT OR DELETE OR UPDATE ON sa_weekly_schedules FOR EACH ROW EXECUTE FUNCTION capture_sa_sync_change('id');

CREATE TRIGGER enforce_bucket_name_length_trigger BEFORE INSERT OR UPDATE OF name ON storage.buckets FOR EACH ROW EXECUTE FUNCTION storage.enforce_bucket_name_length();

CREATE TRIGGER enforce_versioning_status_transition BEFORE UPDATE OF versioning_status ON storage.buckets FOR EACH ROW EXECUTE FUNCTION storage.enforce_versioning_status_transition();

CREATE TRIGGER protect_active_lifecycle_states BEFORE DELETE ON storage.buckets FOR EACH ROW EXECUTE FUNCTION storage.protect_active_lifecycle_states();

CREATE TRIGGER protect_bucket_control_insert BEFORE INSERT ON storage.buckets FOR EACH ROW EXECUTE FUNCTION storage.protect_bucket_control_columns('service_role');

CREATE TRIGGER protect_bucket_control_update BEFORE UPDATE OF lifecycle_configuration, lifecycle_configuration_generation ON storage.buckets FOR EACH ROW EXECUTE FUNCTION storage.protect_bucket_control_columns();

CREATE TRIGGER protect_bucket_control_update_role AFTER UPDATE OF lifecycle_configuration, lifecycle_configuration_generation ON storage.buckets FOR EACH ROW EXECUTE FUNCTION storage.enforce_bucket_lifecycle_service_role('service_role');

CREATE TRIGGER protect_buckets_delete BEFORE DELETE ON storage.buckets FOR EACH STATEMENT EXECUTE FUNCTION storage.protect_delete();

CREATE TRIGGER protect_objects_delete BEFORE DELETE ON storage.objects FOR EACH STATEMENT EXECUTE FUNCTION storage.protect_delete();

CREATE TRIGGER sa_student_guidance_homework_sync AFTER INSERT OR UPDATE ON sa_student_guidance FOR EACH ROW EXECUTE FUNCTION sa_sync_homework_task_from_guidance();

CREATE TRIGGER trg_sa_sync_changes_pulse AFTER INSERT ON sa_sync_changes FOR EACH ROW EXECUTE FUNCTION bump_sa_sync_pulse();

CREATE TRIGGER update_objects_updated_at BEFORE UPDATE ON storage.objects FOR EACH ROW EXECUTE FUNCTION storage.update_updated_at_column();

CREATE TRIGGER wake_lifecycle_on_policy_write AFTER INSERT OR UPDATE OF lifecycle_configuration_generation ON storage.buckets FOR EACH ROW EXECUTE FUNCTION storage.wake_lifecycle_state();

CREATE TRIGGER wake_lifecycle_on_versioning_enable AFTER UPDATE OF versioning_status ON storage.buckets FOR EACH ROW WHEN (new.lifecycle_configuration IS NOT NULL) EXECUTE FUNCTION storage.wake_lifecycle_state();

INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types) VALUES ('student-photos','student-photos','f',262144,'{image/jpeg}') ON CONFLICT (id) DO UPDATE SET name=excluded.name, public=excluded.public, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;

INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types) VALUES ('teacher-documents','teacher-documents','t',15728640,'{application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png,image/webp,video/mp4}') ON CONFLICT (id) DO UPDATE SET name=excluded.name, public=excluded.public, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;

INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types) VALUES ('teacher-shared-inbox','teacher-shared-inbox','f',15728640,'{application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png,image/webp}') ON CONFLICT (id) DO UPDATE SET name=excluded.name, public=excluded.public, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;