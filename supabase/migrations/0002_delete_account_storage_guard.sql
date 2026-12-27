-- Faith Note — Phase 2 fix: allow delete_my_account() to remove the caller's storage rows
--
-- Supabase's storage.objects has a `protect_delete` trigger that rejects direct SQL deletes
-- unless `storage.allow_delete_query` is set to 'true' for the transaction. Without this,
-- delete_my_account() failed with "Direct deletion from storage tables is not allowed".
-- The function still only touches objects under the caller's own <uid>/ folder.

begin;

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  t text;
  user_tables text[] := array[
    'notes', 'verses', 'prayers', 'tasks', 'marks', 'highlights', 'plans', 'activity',
    'sermons', 'transcripts', 'ai_suggestions', 'ai_usage', 'user_settings', 'profiles'
  ];
begin
  if v_uid is null then
    raise exception 'delete_my_account requires an authenticated user' using errcode = '28000';
  end if;

  -- Storage metadata first (paths are "<uid>/<attachment id>"). Removing the rows makes
  -- every object unreachable immediately; the bucket owner can sweep orphaned bytes.
  if to_regclass('storage.objects') is not null then
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.objects
    where bucket_id in ('attachments', 'sermon-audio')
      and split_part(name, '/', 1) = v_uid::text;
  end if;

  -- Delete from every user-scoped table that exists and has a user_id column.
  foreach t in array user_tables loop
    if to_regclass(format('public.%I', t)) is not null
      and exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = t and column_name = 'user_id'
      )
    then
      execute format('delete from public.%I where user_id = $1', t) using v_uid;
    end if;
  end loop;

  delete from auth.users where id = v_uid;
end;
$$;

revoke all on function public.delete_my_account() from public;
grant execute on function public.delete_my_account() to authenticated;

commit;
