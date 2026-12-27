-- Faith Note — Phase 2 data layer
--
-- Additive, idempotent migration for the sync schema, RLS, storage and account deletion.
-- Safe to run against the existing production project (legacy tables are kept and extended)
-- and against a fresh database (tables are created from scratch).
--
-- Apply with:  supabase db push
-- Test with:   supabase test db
--
-- Notes
--   * Sync tables are keyed by (user_id, id); `id` is a client-generated UUID string.
--   * `updated_at` is owned by the server: a BEFORE INSERT OR UPDATE trigger stamps now().
--   * Local-only columns (`dirty`, `base_updated_at`, `seq`, ...) never exist here.
--   * Legacy `marks` and legacy columns (`notes.type`, `notes.scriptures`, `notes.mode`,
--     `deleted`, ...) are kept so older app builds keep working during rollout.

begin;

-- ---------------------------------------------------------------------------
-- 1. Shared helpers
-- ---------------------------------------------------------------------------

create or replace function public.fn_set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.fn_set_updated_at() from public;

-- ---------------------------------------------------------------------------
-- 2. Legacy tables (create when missing, never drop)
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '',
  avatar text not null default '',
  phone text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.contact_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null default '',
  phone text not null default '',
  email text not null default '',
  topic text not null default '',
  message text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer text not null,
  created_at timestamptz not null default now()
);

-- Read-only legacy: old clients still wrote highlights, activity bits and plan JSON here.
create table if not exists public.marks (
  id text not null,
  user_id uuid not null,
  ref text not null default '',
  color text not null default '',
  note text not null default '',
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 3. Synced tables (full definitions for fresh installs)
-- ---------------------------------------------------------------------------

create table if not exists public.notes (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted boolean not null default false,
  title text not null default '',
  church text not null default '',
  preacher text not null default '',
  note_date text,
  type text,
  category text not null default 'sermon',
  scriptures text not null default '',
  mode text not null default 'text',
  body text not null default '',
  plain_text text not null default '',
  pinned boolean not null default false,
  meta jsonb not null default '{}'::jsonb,
  trashed_at timestamptz
);

create table if not exists public.verses (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted boolean not null default false,
  ref text not null default '',
  "text" text not null default '',
  translation text not null default 'KJV',
  book text not null default '',
  chapter integer not null default 0,
  verse_start integer,
  verse_end integer
);

create table if not exists public.prayers (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted boolean not null default false,
  topic text not null default '',
  category text not null default 'Personal',
  status text not null default 'ongoing',
  answered_at timestamptz,
  scripture_refs jsonb not null default '[]'::jsonb,
  reflections text not null default '',
  trashed_at timestamptz
);

create table if not exists public.tasks (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted boolean not null default false,
  title text not null default '',
  done boolean not null default false,
  due text not null default '',
  timer_mins integer not null default 0,
  trashed_at timestamptz
);

create table if not exists public.highlights (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted boolean not null default false,
  translation text not null default 'KJV',
  book text not null default '',
  chapter integer not null default 0,
  verse integer not null default 0,
  color text not null default 'gold',
  note text not null default ''
);

create table if not exists public.plans (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted boolean not null default false,
  type text not null default 'reading',
  scope text not null default '',
  days integer not null default 1,
  start text not null default '',
  done jsonb not null default '[]'::jsonb,
  title text not null default '',
  description text not null default '',
  plan_days jsonb not null default '[]'::jsonb
);

create table if not exists public.activity (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted boolean not null default false,
  day text not null default '',
  bits integer not null default 0
);

-- ---------------------------------------------------------------------------
-- 4. Legacy tables: add every column the new client selects (keeps existing rows)
-- ---------------------------------------------------------------------------

alter table public.profiles add column if not exists name text not null default '';
alter table public.profiles add column if not exists avatar text not null default '';
alter table public.profiles add column if not exists phone text not null default '';
alter table public.profiles add column if not exists created_at timestamptz not null default now();
alter table public.profiles add column if not exists updated_at timestamptz not null default now();

alter table public.contact_requests add column if not exists name text not null default '';
alter table public.contact_requests add column if not exists phone text not null default '';
alter table public.contact_requests add column if not exists email text not null default '';
alter table public.contact_requests add column if not exists topic text not null default '';
alter table public.contact_requests add column if not exists message text not null default '';
alter table public.contact_requests add column if not exists created_at timestamptz not null default now();

alter table public.referrals add column if not exists referrer text;
alter table public.referrals add column if not exists created_at timestamptz not null default now();

-- notes: legacy rows have `type` (display label) but no `category`/`plain_text`/...
alter table public.notes add column if not exists created_at timestamptz not null default now();
alter table public.notes add column if not exists updated_at timestamptz not null default now();
alter table public.notes add column if not exists deleted_at timestamptz;
alter table public.notes add column if not exists deleted boolean not null default false;
alter table public.notes add column if not exists title text not null default '';
alter table public.notes add column if not exists church text not null default '';
alter table public.notes add column if not exists preacher text not null default '';
alter table public.notes add column if not exists note_date text;
alter table public.notes add column if not exists type text;
alter table public.notes add column if not exists category text not null default 'sermon';
alter table public.notes add column if not exists scriptures text not null default '';
alter table public.notes add column if not exists mode text not null default 'text';
alter table public.notes add column if not exists body text not null default '';
-- Nullable on purpose: legacy rows keep NULL so the client derives plain text from `body`.
alter table public.notes add column if not exists plain_text text;
alter table public.notes add column if not exists pinned boolean not null default false;
alter table public.notes add column if not exists meta jsonb not null default '{}'::jsonb;
alter table public.notes add column if not exists trashed_at timestamptz;

-- Existing server rows only have `type`; map them to the new category keys once.
update public.notes
set category = case lower(btrim(coalesce(type, '')))
    when 'bible study' then 'study'
    when 'study' then 'study'
    when 'meditation' then 'meditation'
    when 'teaching' then 'teaching'
    when 'special programme' then 'conference'
    when 'conference' then 'conference'
    when 'plain note' then 'general'
    when 'general' then 'general'
    when 'midweek service' then 'sermon'
    when 'sunday service' then 'sermon'
    when 'sermon' then 'sermon'
    else 'sermon'
  end
where coalesce(btrim(category), '') = ''
   or (
     category = 'sermon'
     and coalesce(btrim(type), '') <> ''
     and lower(btrim(type)) not in ('sunday service', 'midweek service', 'sermon')
   );

update public.notes set updated_at = coalesce(updated_at, created_at, now()) where updated_at is null;
update public.notes set created_at = coalesce(created_at, now()) where created_at is null;

alter table public.verses add column if not exists created_at timestamptz not null default now();
alter table public.verses add column if not exists updated_at timestamptz not null default now();
alter table public.verses add column if not exists deleted_at timestamptz;
alter table public.verses add column if not exists deleted boolean not null default false;
alter table public.verses add column if not exists ref text not null default '';
alter table public.verses add column if not exists text text not null default '';
alter table public.verses add column if not exists translation text not null default 'KJV';
-- Nullable on purpose: legacy rows have no book/chapter yet, so the client parses `ref`.
alter table public.verses add column if not exists book text;
alter table public.verses add column if not exists chapter integer;
alter table public.verses add column if not exists verse_start integer;
alter table public.verses add column if not exists verse_end integer;

alter table public.prayers add column if not exists created_at timestamptz not null default now();
alter table public.prayers add column if not exists updated_at timestamptz not null default now();
alter table public.prayers add column if not exists deleted_at timestamptz;
alter table public.prayers add column if not exists deleted boolean not null default false;
alter table public.prayers add column if not exists topic text not null default '';
alter table public.prayers add column if not exists category text not null default 'Personal';
alter table public.prayers add column if not exists status text not null default 'ongoing';
alter table public.prayers add column if not exists answered_at timestamptz;
alter table public.prayers add column if not exists scripture_refs jsonb not null default '[]'::jsonb;
alter table public.prayers add column if not exists reflections text not null default '';
alter table public.prayers add column if not exists trashed_at timestamptz;

alter table public.tasks add column if not exists created_at timestamptz not null default now();
alter table public.tasks add column if not exists updated_at timestamptz not null default now();
alter table public.tasks add column if not exists deleted_at timestamptz;
alter table public.tasks add column if not exists deleted boolean not null default false;
alter table public.tasks add column if not exists title text not null default '';
alter table public.tasks add column if not exists done boolean not null default false;
alter table public.tasks add column if not exists due text not null default '';
alter table public.tasks add column if not exists timer_mins integer not null default 0;
alter table public.tasks add column if not exists trashed_at timestamptz;

-- The old app stored `tasks.due` as a timestamp. The new client writes '' or 'YYYY-MM-DD[THH:mm]'
-- strings, so normalise the column to text once (no-op on fresh installs).
do $$
declare
  v_type text;
  v_expr text;
begin
  select data_type into v_type
  from information_schema.columns
  where table_schema = 'public' and table_name = 'tasks' and column_name = 'due';

  if v_type is not null and v_type <> 'text' then
    v_expr := case v_type
      when 'timestamp with time zone' then 'to_char(due at time zone ''UTC'', ''YYYY-MM-DD"T"HH24:MI:SS"Z"'')'
      when 'timestamp without time zone' then 'to_char(due, ''YYYY-MM-DD"T"HH24:MI:SS'')'
      when 'date' then 'to_char(due, ''YYYY-MM-DD'')'
      else 'due::text'
    end;
    execute 'alter table public.tasks alter column due drop default';
    execute format('alter table public.tasks alter column due type text using coalesce(%s, '''')', v_expr);
    execute 'alter table public.tasks alter column due set default ''''';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Phase 3–5 tables (declared now so schema and RLS land in one migration)
-- ---------------------------------------------------------------------------

create table if not exists public.sermons (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted boolean not null default false,
  note_id text not null default '',
  title text not null default '',
  audio_path text not null default '',
  duration_s integer not null default 0,
  recorded_at timestamptz,
  keep_audio boolean not null default false,
  transcript_status text not null default 'none'
);

create table if not exists public.transcripts (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted boolean not null default false,
  sermon_id text not null default '',
  segments jsonb not null default '[]'::jsonb,
  full_text text not null default ''
);

create table if not exists public.ai_suggestions (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted boolean not null default false,
  note_id text not null default '',
  kind text not null default 'point',
  text text not null default '',
  refs jsonb not null default '[]'::jsonb,
  source text not null default 'inferred',
  status text not null default 'new'
);

create table if not exists public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  feature text not null default '',
  model text not null default '',
  neurons numeric(12, 3) not null default 0,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.user_settings (
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null,
  value jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

create table if not exists public.bible_translations (
  id text primary key,
  name text not null default '',
  language text not null default 'en',
  licence text not null default 'public-domain',
  is_public_domain boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.bible_verses (
  translation text not null references public.bible_translations (id) on delete cascade,
  book integer not null,
  chapter integer not null,
  verse integer not null,
  text text not null,
  search_vector tsvector generated always as (to_tsvector('english'::regconfig, coalesce(text, ''))) stored,
  primary key (translation, book, chapter, verse)
);

create index if not exists bible_verses_search_idx on public.bible_verses using gin (search_vector);

-- ---------------------------------------------------------------------------
-- 6. Unique keys for `onConflict: 'user_id,id'` upserts and cursor ordering
-- ---------------------------------------------------------------------------

create unique index if not exists notes_user_id_id_uidx on public.notes (user_id, id);
create unique index if not exists verses_user_id_id_uidx on public.verses (user_id, id);
create unique index if not exists prayers_user_id_id_uidx on public.prayers (user_id, id);
create unique index if not exists tasks_user_id_id_uidx on public.tasks (user_id, id);
create unique index if not exists highlights_user_id_id_uidx on public.highlights (user_id, id);
create unique index if not exists plans_user_id_id_uidx on public.plans (user_id, id);
create unique index if not exists activity_user_id_id_uidx on public.activity (user_id, id);
create unique index if not exists marks_user_id_id_uidx on public.marks (user_id, id);
create unique index if not exists sermons_user_id_id_uidx on public.sermons (user_id, id);
create unique index if not exists transcripts_user_id_id_uidx on public.transcripts (user_id, id);
create unique index if not exists ai_suggestions_user_id_id_uidx on public.ai_suggestions (user_id, id);
create unique index if not exists profiles_user_id_uidx on public.profiles (user_id);

-- Keyset pagination support: (user_id, updated_at, id) per synced table.
create index if not exists notes_user_updated_id_idx on public.notes (user_id, updated_at, id);
create index if not exists verses_user_updated_id_idx on public.verses (user_id, updated_at, id);
create index if not exists prayers_user_updated_id_idx on public.prayers (user_id, updated_at, id);
create index if not exists tasks_user_updated_id_idx on public.tasks (user_id, updated_at, id);
create index if not exists highlights_user_updated_id_idx on public.highlights (user_id, updated_at, id);
create index if not exists plans_user_updated_id_idx on public.plans (user_id, updated_at, id);
create index if not exists activity_user_updated_id_idx on public.activity (user_id, updated_at, id);
create index if not exists ai_usage_user_idx on public.ai_usage (user_id, created_at);

-- ---------------------------------------------------------------------------
-- 7. updated_at triggers (server owns updated_at on insert and update)
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
  stamped text[] := array[
    'notes', 'verses', 'prayers', 'tasks', 'highlights', 'plans', 'activity',
    'profiles', 'sermons', 'transcripts', 'ai_suggestions', 'user_settings'
  ];
begin
  foreach t in array stamped loop
    execute format('drop trigger if exists fn_set_updated_at on public.%I', t);
    execute format(
      'create trigger fn_set_updated_at before insert or update on public.%I for each row execute function public.fn_set_updated_at()',
      t
    );
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 8. Row level security
-- ---------------------------------------------------------------------------

-- 8a. Owner-only tables. Any pre-existing policy on these tables is replaced by an
--     owner-only policy so we never depend on unknown production policies.
do $$
declare
  t text;
  pol record;
  owner_tables text[] := array[
    'notes', 'verses', 'prayers', 'tasks', 'marks', 'highlights', 'plans', 'activity',
    'profiles', 'sermons', 'transcripts', 'ai_suggestions', 'user_settings'
  ];
begin
  foreach t in array owner_tables loop
    execute format('alter table public.%I enable row level security', t);
    for pol in
      select policyname from pg_policies where schemaname = 'public' and tablename = t
    loop
      execute format('drop policy %I on public.%I', pol.policyname, t);
    end loop;
    execute format(
      'create policy %I on public.%I for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id)',
      t || '_owner_all', t
    );
  end loop;
end $$;

-- 8b. contact_requests: anyone may submit; nobody but the service role may read or change.
alter table public.contact_requests enable row level security;
do $$
declare
  pol record;
begin
  for pol in
    select policyname from pg_policies where schemaname = 'public' and tablename = 'contact_requests'
  loop
    execute format('drop policy %I on public.contact_requests', pol.policyname);
  end loop;
  execute 'create policy contact_requests_insert_anyone on public.contact_requests for insert to anon, authenticated with check (true)';
end $$;

-- 8c. referrals: a visitor may store the code that referred them; a signed-in user may
--     count only rows whose referrer equals their own code (first 8 characters of the uid).
alter table public.referrals enable row level security;
do $$
declare
  pol record;
begin
  for pol in
    select policyname from pg_policies where schemaname = 'public' and tablename = 'referrals'
  loop
    execute format('drop policy %I on public.referrals', pol.policyname);
  end loop;
  execute $p$
    create policy referrals_insert_anyone on public.referrals
      for insert to anon, authenticated
      with check (
        referrer ~ '^[A-Za-z0-9-]{6,12}$'
        and (auth.uid() is null or referrer <> left(auth.uid()::text, 8))
      )
  $p$;
  execute $p$
    create policy referrals_select_own on public.referrals
      for select to authenticated
      using (referrer = left(auth.uid()::text, 8))
  $p$;
end $$;

-- 8d. ai_usage: written by the Worker's service role only; users read their own rows.
alter table public.ai_usage enable row level security;
do $$
declare
  pol record;
begin
  for pol in
    select policyname from pg_policies where schemaname = 'public' and tablename = 'ai_usage'
  loop
    execute format('drop policy %I on public.ai_usage', pol.policyname);
  end loop;
  execute 'create policy ai_usage_select_own on public.ai_usage for select to authenticated using (auth.uid() = user_id)';
end $$;

-- 8e. Bible tables: public-domain text, readable by everyone, writable only by the service role.
alter table public.bible_translations enable row level security;
alter table public.bible_verses enable row level security;
do $$
declare
  pol record;
begin
  for pol in
    select policyname from pg_policies
    where schemaname = 'public' and tablename in ('bible_translations', 'bible_verses')
  loop
    execute format('drop policy %I on public.%I', pol.policyname, pol.tablename);
  end loop;
  execute 'create policy bible_translations_public_read on public.bible_translations for select to anon, authenticated using (true)';
  execute 'create policy bible_verses_public_read on public.bible_verses for select to anon, authenticated using (true)';
end $$;

-- ---------------------------------------------------------------------------
-- 9. Table privileges (defence in depth; RLS alone should not be the only lock)
-- ---------------------------------------------------------------------------

-- User data: signed-in owner only. Anon gets nothing.
revoke all on table
  public.notes, public.verses, public.prayers, public.tasks, public.marks,
  public.highlights, public.plans, public.activity, public.profiles,
  public.sermons, public.transcripts, public.ai_suggestions, public.user_settings
from anon;
grant select, insert, update, delete on table
  public.notes, public.verses, public.prayers, public.tasks, public.marks,
  public.highlights, public.plans, public.activity, public.profiles,
  public.sermons, public.transcripts, public.ai_suggestions, public.user_settings
to authenticated;

-- Usage: select only for users; inserts come from the service role.
revoke all on table public.ai_usage from anon, authenticated;
grant select on table public.ai_usage to authenticated;

-- Contact form: insert only.
revoke all on table public.contact_requests from anon, authenticated;
grant insert on table public.contact_requests to anon, authenticated;

-- Referrals: insert for visitors, select for signed-in users (row filter is the policy).
revoke all on table public.referrals from anon, authenticated;
grant insert on table public.referrals to anon, authenticated;
grant select on table public.referrals to authenticated;

-- Bible: read only for clients.
revoke all on table public.bible_translations, public.bible_verses from anon, authenticated;
grant select on table public.bible_translations, public.bible_verses to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 10. Storage buckets and policies (private; objects live under "<uid>/...")
-- ---------------------------------------------------------------------------

do $$
declare
  pol record;
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public)
    values ('attachments', 'attachments', false), ('sermon-audio', 'sermon-audio', false)
    on conflict (id) do update set public = false;

    -- Per-bucket limits when the storage schema supports them.
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit'
    ) then
      update storage.buckets set file_size_limit = 8388608 where id = 'attachments';
      update storage.buckets set file_size_limit = 52428800 where id = 'sermon-audio';
    end if;
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types'
    ) then
      update storage.buckets
      set allowed_mime_types = array['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-m4a', 'audio/aac']
      where id = 'sermon-audio';
    end if;
  end if;

  if to_regclass('storage.objects') is not null then
    -- Replace any pre-existing policy that targets these two buckets.
    for pol in
      select policyname from pg_policies
      where schemaname = 'storage'
        and tablename = 'objects'
        and (
          coalesce(qual, '') ilike '%''attachments''%'
          or coalesce(with_check, '') ilike '%''attachments''%'
          or coalesce(qual, '') ilike '%''sermon-audio''%'
          or coalesce(with_check, '') ilike '%''sermon-audio''%'
        )
    loop
      execute format('drop policy %I on storage.objects', pol.policyname);
    end loop;

    execute $p$
      create policy faithnote_attachments_select on storage.objects
        for select to authenticated
        using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text)
    $p$;
    execute $p$
      create policy faithnote_attachments_insert on storage.objects
        for insert to authenticated
        with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text)
    $p$;
    execute $p$
      create policy faithnote_attachments_update on storage.objects
        for update to authenticated
        using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text)
        with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text)
    $p$;
    execute $p$
      create policy faithnote_attachments_delete on storage.objects
        for delete to authenticated
        using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text)
    $p$;

    execute $p$
      create policy faithnote_sermon_audio_select on storage.objects
        for select to authenticated
        using (bucket_id = 'sermon-audio' and (storage.foldername(name))[1] = auth.uid()::text)
    $p$;
    execute $p$
      create policy faithnote_sermon_audio_insert on storage.objects
        for insert to authenticated
        with check (bucket_id = 'sermon-audio' and (storage.foldername(name))[1] = auth.uid()::text)
    $p$;
    execute $p$
      create policy faithnote_sermon_audio_update on storage.objects
        for update to authenticated
        using (bucket_id = 'sermon-audio' and (storage.foldername(name))[1] = auth.uid()::text)
        with check (bucket_id = 'sermon-audio' and (storage.foldername(name))[1] = auth.uid()::text)
    $p$;
    execute $p$
      create policy faithnote_sermon_audio_delete on storage.objects
        for delete to authenticated
        using (bucket_id = 'sermon-audio' and (storage.foldername(name))[1] = auth.uid()::text)
    $p$;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 11. delete_my_account(): remove the caller's rows, files and auth user
-- ---------------------------------------------------------------------------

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
