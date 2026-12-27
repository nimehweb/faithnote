-- Faith Note — Phase 2 fix: revoke EXECUTE on delete_my_account() from anon
--
-- Supabase grants EXECUTE on new public functions to anon/authenticated by default
-- (ALTER DEFAULT PRIVILEGES). The Phase 2 function therefore reached its body when called
-- anonymously and raised 28000 instead of being refused with 42501. Revoke the anon grant
-- explicitly so anonymous calls are denied before the function runs.

begin;

revoke all on function public.delete_my_account() from public;
revoke all on function public.delete_my_account() from anon;
revoke all on function public.fn_set_updated_at() from public;
revoke all on function public.fn_set_updated_at() from anon;
grant execute on function public.delete_my_account() to authenticated;

commit;
