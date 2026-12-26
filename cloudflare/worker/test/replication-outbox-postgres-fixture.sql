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


-- Representative structured-only baseline fixture columns and rows.
ALTER TABLE public.sa_classes ADD COLUMN label text, ADD COLUMN grade text, ADD COLUMN section text, ADD COLUMN teacher_name text, ADD COLUMN teacher_user text;
ALTER TABLE public.sa_students ADD COLUMN first_name text, ADD COLUMN last_name text, ADD COLUMN code text, ADD COLUMN class_id text, ADD COLUMN father_name text, ADD COLUMN created_at timestamptz, ADD COLUMN nationality text, ADD COLUMN birth_date text, ADD COLUMN photo_path text;
ALTER TABLE public.sa_attendance ADD COLUMN student_id text, ADD COLUMN class_id text, ADD COLUMN date text, ADD COLUMN status text, ADD COLUMN recorded_by text, ADD COLUMN created_at timestamptz, ADD COLUMN weekday text;
ALTER TABLE public.sa_discipline ADD COLUMN student_id text, ADD COLUMN class_id text, ADD COLUMN date text, ADD COLUMN weekday text, ADD COLUMN details text, ADD COLUMN created_by text, ADD COLUMN created_role text, ADD COLUMN status text, ADD COLUMN created_at timestamptz, ADD COLUMN category text;
ALTER TABLE public.sa_evaluations ADD COLUMN student_id text, ADD COLUMN class_id text, ADD COLUMN month text, ADD COLUMN subject text, ADD COLUMN weekday text, ADD COLUMN date text, ADD COLUMN score numeric, ADD COLUMN level text, ADD COLUMN notes text, ADD COLUMN recorded_by text, ADD COLUMN created_at timestamptz;
ALTER TABLE public.sa_scores ADD COLUMN student_id text, ADD COLUMN subject text, ADD COLUMN score numeric, ADD COLUMN level text, ADD COLUMN updated_at timestamptz;
ALTER TABLE public.sa_class_homework ADD COLUMN class_id text, ADD COLUMN class_name text, ADD COLUMN title text, ADD COLUMN items jsonb, ADD COLUMN assigned_by text, ADD COLUMN assigned_username text, ADD COLUMN assigned_at timestamptz, ADD COLUMN due_date text, ADD COLUMN active boolean, ADD COLUMN created_at timestamptz, ADD COLUMN updated_at timestamptz;
ALTER TABLE public.sa_class_homework_feedback ADD COLUMN task_id text, ADD COLUMN class_id text, ADD COLUMN student_id text, ADD COLUMN status text, ADD COLUMN comment text, ADD COLUMN teacher_username text, ADD COLUMN teacher_name text, ADD COLUMN created_at timestamptz;
ALTER TABLE public.sa_weekly_schedules ADD COLUMN class_id text, ADD COLUMN owner text, ADD COLUMN owner_name text, ADD COLUMN updated_at timestamptz, ADD COLUMN slots jsonb, ADD COLUMN created_at timestamptz;
ALTER TABLE public.sa_messages ADD COLUMN sender_name text, ADD COLUMN sender_username text, ADD COLUMN sender_role text, ADD COLUMN message_text text, ADD COLUMN created_at timestamptz, ADD COLUMN kind text, ADD COLUMN body text, ADD COLUMN audio_url text;
ALTER TABLE public.sa_achievements ADD COLUMN student_id text, ADD COLUMN class_id text, ADD COLUMN kind text, ADD COLUMN status text, ADD COLUMN title text, ADD COLUMN category text, ADD COLUMN reason text, ADD COLUMN created_at timestamptz, ADD COLUMN medal_image_url text;
ALTER TABLE public.sa_activities ADD COLUMN student_id text, ADD COLUMN class_id text, ADD COLUMN type text, ADD COLUMN subject text, ADD COLUMN date text, ADD COLUMN notes text, ADD COLUMN created_at timestamptz;
ALTER TABLE public.sa_competencies ADD COLUMN student_id text, ADD COLUMN name text, ADD COLUMN level text;
ALTER TABLE public.sa_homework_tasks ADD COLUMN student_id text, ADD COLUMN class_id text, ADD COLUMN subject text, ADD COLUMN homework text, ADD COLUMN guidance text, ADD COLUMN assigned_by text, ADD COLUMN assigned_at timestamptz, ADD COLUMN due_date text, ADD COLUMN active boolean, ADD COLUMN created_at timestamptz;
ALTER TABLE public.sa_homework_feedback ADD COLUMN task_id text, ADD COLUMN student_id text, ADD COLUMN class_id text, ADD COLUMN status text, ADD COLUMN comment text, ADD COLUMN created_at timestamptz;
ALTER TABLE public.sa_student_guidance ADD COLUMN student_id text, ADD COLUMN class_id text, ADD COLUMN subject text, ADD COLUMN guidance text, ADD COLUMN homework text, ADD COLUMN created_at timestamptz;
ALTER TABLE public.sa_users ADD COLUMN created_at timestamptz;

INSERT INTO public.sa_classes(id,label,grade,section,teacher_name,teacher_user)
VALUES ('class-stage3','پایه اول - الف','1','الف','معلم آزمایشی','teacher-stage3');
INSERT INTO public.sa_students(id,first_name,last_name,code,class_id,father_name,created_at,nationality,birth_date,photo_path)
VALUES ('student-stage3','دانش‌آموز','آزمایشی','S-001','class-stage3','ولی آزمایشی',now(),'IR','1398/01/01','must-not-replicate/photo.jpg');
INSERT INTO public.sa_attendance(id,student_id,class_id,date,status,recorded_by,created_at,weekday)
VALUES ('attendance-stage3','student-stage3','class-stage3','1405/09/13','absent','teacher-stage3',now(),'شنبه');
INSERT INTO public.sa_discipline(id,student_id,class_id,date,weekday,details,created_by,created_role,status,created_at,category)
VALUES ('discipline-stage3','student-stage3','class-stage3','1405/09/13','شنبه','تذکر آزمایشی','teacher-stage3','teacher','open',now(),'رفتاری');
INSERT INTO public.sa_evaluations(id,student_id,class_id,month,subject,weekday,date,score,level,notes,recorded_by,created_at)
VALUES ('evaluation-stage3','student-stage3','class-stage3','آذر','ریاضی','شنبه','1405/09/13',18,'خوب','ارزشیابی آزمایشی','teacher-stage3',now());
INSERT INTO public.sa_scores(id,student_id,subject,score,level,updated_at)
VALUES ('score-stage3','student-stage3','علوم',19,'عالی',now());
INSERT INTO public.sa_class_homework(id,class_id,class_name,title,items,assigned_by,assigned_username,assigned_at,due_date,active,created_at,updated_at)
VALUES ('homework-stage3','class-stage3','پایه اول الف','تمرین آزمایشی','[{"title":"تمرین ریاضی","text":"حل شود","file_path":"must-not-replicate/file.pdf"}]'::jsonb,'teacher-stage3','teacher-stage3',now(),'1405/09/14',true,now(),now());
INSERT INTO public.sa_class_homework_feedback(id,task_id,class_id,student_id,status,comment,teacher_username,teacher_name,created_at)
VALUES ('feedback-stage3','homework-stage3','class-stage3','student-stage3','done','بازخورد آزمایشی','teacher-stage3','معلم آزمایشی',now());
INSERT INTO public.sa_weekly_schedules(id,class_id,owner,owner_name,updated_at,slots,created_at)
VALUES ('schedule-stage3','class-stage3','teacher-stage3','معلم آزمایشی',now(),'[{"day":"شنبه","subject":"ریاضی","file_url":"must-not-replicate"}]'::jsonb,now());
INSERT INTO public.sa_messages(id,sender_name,sender_username,sender_role,message_text,created_at,kind,body,audio_url)
VALUES ('message-stage3','مدیر آزمایشی','manager-stage3','manager','اطلاعیه متنی آزمایشی',now(),'notice','متن پیام','must-not-replicate/audio.mp3');
INSERT INTO public.sa_achievements(id,student_id,class_id,kind,status,title,category,reason,created_at,medal_image_url)
VALUES ('achievement-stage3','student-stage3','class-stage3','commendation','approved','تشویق آزمایشی','آموزشی','تلاش خوب',now(),'must-not-replicate/medal.png');
INSERT INTO public.sa_activities(id,student_id,class_id,type,subject,date,notes,created_at)
VALUES ('activity-stage3','student-stage3','class-stage3','question','فارسی','1405/09/13','پرسش کلاسی',now());
INSERT INTO public.sa_competencies(id,student_id,name,level)
VALUES ('competency-stage3','student-stage3','مسئولیت‌پذیری','خوب');
INSERT INTO public.sa_homework_tasks(id,student_id,class_id,subject,homework,guidance,assigned_by,assigned_at,due_date,active,created_at)
VALUES ('task-stage3','student-stage3','class-stage3','فارسی','روخوانی درس','تمرین شود','teacher-stage3',now(),'1405/09/14',true,now());
INSERT INTO public.sa_homework_feedback(id,task_id,student_id,class_id,status,comment,created_at)
VALUES ('task-feedback-stage3','task-stage3','student-stage3','class-stage3','done','انجام شد',now());
INSERT INTO public.sa_student_guidance(id,student_id,class_id,subject,guidance,homework,created_at)
VALUES ('guidance-stage3','student-stage3','class-stage3','ریاضی','تمرین بیشتر','صفحه ۱۲',now());
INSERT INTO public.sa_users(id,username,full_name,password,role,class_ids,created_at)
VALUES ('teacher-stage3','teacher-stage3','معلم آزمایشی','secret-never-export','teacher',ARRAY['class-stage3'],now());
INSERT INTO public.profiles(id,full_name,role,class_name,created_at)
VALUES ('8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b3001','معلم آزمایشی','teacher','پایه اول الف',now());
INSERT INTO public.teacher_entries(teacher_id,entry_type,entry_date,student_name,subject,details,created_at)
VALUES ('8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b3001','attendance','1405/09/13','دانش‌آموز آزمایشی','حضور و غیاب','سابقه آزمایشی',now());
