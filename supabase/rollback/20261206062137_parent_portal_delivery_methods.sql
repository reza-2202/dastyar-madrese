-- Rollback for 20261206010000_parent_portal_delivery_methods.sql.
-- Restores the previous permission RPC contract and removes only the additive method setting.
drop function if exists public.set_teacher_parent_portal_methods(text,text,text[]);

create or replace function public.get_teacher_parent_link_permission(p_username text, p_password text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare v_user record; v_enabled boolean;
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
  select enabled into v_enabled
  from public.sa_teacher_parent_link_permission
  where id=true;
  return jsonb_build_object('enabled',coalesce(v_enabled,false));
end;
$function$;

alter table public.sa_teacher_parent_link_permission
  drop constraint if exists sa_teacher_parent_link_permission_allowed_methods_check;
alter table public.sa_teacher_parent_link_permission
  drop column if exists allowed_methods;
