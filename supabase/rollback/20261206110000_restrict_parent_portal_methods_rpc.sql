-- Rollback for 20261206110000_restrict_parent_portal_methods_rpc.sql.
-- Restores the prior privilege state: get permission was restricted; set methods had PUBLIC execute.
revoke all on function public.get_teacher_parent_link_permission(text,text) from public;
grant execute on function public.get_teacher_parent_link_permission(text,text) to anon, authenticated;

grant execute on function public.set_teacher_parent_portal_methods(text,text,text[]) to public;
grant execute on function public.set_teacher_parent_portal_methods(text,text,text[]) to anon, authenticated;
