-- Restrict execution of parent delivery permission RPCs to the intended API roles.
-- The methods-setting RPC is security-definer and must not inherit PUBLIC execution.
revoke all on function public.get_teacher_parent_link_permission(text,text) from public;
revoke all on function public.set_teacher_parent_portal_methods(text,text,text[]) from public;

grant execute on function public.get_teacher_parent_link_permission(text,text) to anon, authenticated;
grant execute on function public.set_teacher_parent_portal_methods(text,text,text[]) to anon, authenticated;
