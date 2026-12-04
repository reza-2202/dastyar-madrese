DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
CREATE TABLE public.sa_achievements (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_activities (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_attendance (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_class_homework (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_class_homework_feedback (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_classes (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_competencies (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_discipline (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_documents (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_evaluations (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_finance (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_homework_feedback (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_homework_tasks (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_messages (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_scores (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_shared_inbox_files (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_student_guidance (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_students (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_users (
  id text PRIMARY KEY, username text, full_name text, password text NOT NULL,
  role text, class_ids text[], payload text, metadata jsonb
);
CREATE TABLE public.sa_weekly_schedules (id text PRIMARY KEY, payload text);
CREATE TABLE public.sa_teacher_parent_link_permission (id boolean PRIMARY KEY, enabled boolean NOT NULL);

CREATE TABLE public.profiles (id uuid PRIMARY KEY, full_name text, role text, class_name text, created_at timestamptz);
CREATE TABLE public.teacher_entries (id bigserial PRIMARY KEY, teacher_id uuid, entry_type text, entry_date text, student_name text, subject text, details text, created_at timestamptz);
