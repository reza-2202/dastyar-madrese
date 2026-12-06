-- Add centrally managed delivery methods for parent portal packages.
-- Existing teachers retain the legacy Supabase method by default.
alter table public.sa_teacher_parent_link_permission
  add column if not exists allowed_methods text[] not null default array['supabase']::text[];

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'sa_teacher_parent_link_permission_allowed_methods_check'
      and conrelid = 'public.sa_teacher_parent_link_permission'::regclass
  ) then
    alter table public.sa_teacher_parent_link_permission
      add constraint sa_teacher_parent_link_permission_allowed_methods_check
      check (allowed_methods <@ array['supabase','file','storage']::text[]);
  end if;
end $$;

create or replace function public.get_teacher_parent_link_permission(
  p_username text,
  p_password text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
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
$function$;

create or replace function public.set_teacher_parent_portal_methods(
  p_username text,
  p_password text,
  p_methods text[]
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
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
$function$;

grant execute on function public.get_teacher_parent_link_permission(text,text) to anon, authenticated;
grant execute on function public.set_teacher_parent_portal_methods(text,text,text[]) to anon, authenticated;
