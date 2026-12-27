-- Faith Note — Phase 2 RLS, storage and account-deletion tests (pgTAP)
--
-- Run with:  supabase test db
-- Everything happens inside one transaction that is rolled back at the end.
--
-- Users used below:
--   A = aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa  (referral code = 'aaaaaaaa')
--   B = bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb  (referral code = 'bbbbbbbb')
--   C = cccccccc-cccc-4ccc-8ccc-cccccccccccc  (never created; used for spoofed inserts)

begin;

select no_plan();

-- ---------------------------------------------------------------------------
-- Fixtures (inserted as the migration owner, which bypasses RLS)
-- ---------------------------------------------------------------------------

insert into auth.users
  (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
   confirmation_token, recovery_token, email_change_token_new, email_change,
   raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'rls-a@example.test', '', now(),
   '', '', '', '', '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'rls-b@example.test', '', now(),
   '', '', '', '', '{}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (user_id, name) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Alice'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Bob');

insert into public.notes (id, user_id, title, category) values
  ('note-a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Alice note', 'study'),
  ('note-b', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Bob note', 'general');

insert into public.verses (id, user_id, ref, text) values
  ('verse-a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'John 3:16', 'For God so loved the world'),
  ('verse-b', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Psalm 23:1', 'The LORD is my shepherd');

insert into public.prayers (id, user_id, topic) values
  ('prayer-a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Alice prayer'),
  ('prayer-b', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Bob prayer');

insert into public.tasks (id, user_id, title) values
  ('task-a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Alice task'),
  ('task-b', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Bob task');

insert into public.highlights (id, user_id, book, chapter, verse) values
  ('hl-a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'John', 3, 16),
  ('hl-b', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'John', 3, 16);

insert into public.plans (id, user_id, title, plan_days) values
  ('plan-a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Alice plan', '[{"title":"Day 1","ref":"John 1"}]'::jsonb),
  ('plan-b', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Bob plan', '[]'::jsonb);

insert into public.activity (id, user_id, day, bits) values
  ('act-a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-06-01', 5),
  ('act-b', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '2026-06-01', 3);

insert into public.marks (id, user_id, ref, color) values
  ('mark-a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bJohn.3.16', 'y'),
  ('mark-b', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'bJohn.3.16', 'g');

insert into public.referrals (referrer) values ('aaaaaaaa'), ('bbbbbbbb');

insert into public.ai_usage (user_id, feature) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'explain'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'explain');

insert into public.bible_translations (id, name) values ('P2T', 'Phase 2 Test Translation');
insert into public.bible_verses (translation, book, chapter, verse, text) values
  ('P2T', 43, 3, 16, 'For God so loved the world, that he gave his only begotten Son.');

insert into storage.objects (bucket_id, name) values
  ('attachments', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/att-a'),
  ('attachments', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/att-b'),
  ('sermon-audio', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/sermon-a.webm'),
  ('sermon-audio', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/sermon-b.webm');

-- ---------------------------------------------------------------------------
-- 1. Schema
-- ---------------------------------------------------------------------------

select is(
  (select count(*)::int from information_schema.tables
   where table_schema = 'public'
     and table_name = any (array[
       'notes', 'verses', 'prayers', 'tasks', 'highlights', 'plans', 'activity',
       'profiles', 'marks', 'contact_requests', 'referrals', 'sermons', 'transcripts',
       'ai_suggestions', 'ai_usage', 'user_settings', 'bible_translations', 'bible_verses'
     ])),
  18,
  'all Phase 2 tables exist'
);

select is(
  (select count(*)::int from pg_class c
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = any (array[
       'notes', 'verses', 'prayers', 'tasks', 'marks', 'highlights', 'plans', 'activity',
       'profiles', 'sermons', 'transcripts', 'ai_suggestions', 'user_settings', 'ai_usage',
       'contact_requests', 'referrals', 'bible_translations', 'bible_verses'
     ])
     and c.relrowsecurity),
  18,
  'row level security is enabled on every application table'
);

select has_column('public', 'notes', 'type', 'legacy notes.type column is kept for old clients');
select has_column('public', 'notes', 'scriptures', 'legacy notes.scriptures column is kept');
select has_column('public', 'notes', 'mode', 'legacy notes.mode column is kept');
select has_column('public', 'notes', 'category', 'notes.category exists');
select has_column('public', 'notes', 'plain_text', 'notes.plain_text exists');
select has_column('public', 'notes', 'deleted', 'legacy notes.deleted tombstone flag is kept');
select has_column('public', 'notes', 'deleted_at', 'notes.deleted_at exists');
select has_column('public', 'notes', 'meta', 'notes.meta exists');
select has_column('public', 'notes', 'trashed_at', 'notes.trashed_at exists');
select has_column('public', 'notes', 'pinned', 'notes.pinned exists');

select is(
  (select data_type from information_schema.columns
   where table_schema = 'public' and table_name = 'tasks' and column_name = 'due'),
  'text',
  'tasks.due is text so the new client can write empty or date-only values'
);

select has_function('public', 'delete_my_account', array[]::text[], 'delete_my_account() exists');
select ok(
  has_function_privilege('authenticated', 'public.delete_my_account()', 'execute'),
  'signed-in users may call delete_my_account()'
);
select ok(
  not has_function_privilege('anon', 'public.delete_my_account()', 'execute'),
  'anonymous visitors may not call delete_my_account()'
);

select is(
  (select count(*)::int from storage.buckets
   where id in ('attachments', 'sermon-audio') and public = false),
  2,
  'attachments and sermon-audio buckets exist and are private'
);

select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'public' and tablename = 'bible_verses'
      and indexname = 'bible_verses_search_idx' and indexdef ilike '%using gin%'
  ),
  'bible_verses has a GIN full-text search index'
);

select is(
  (select count(*)::int from pg_policies
   where schemaname = 'public' and tablename = 'notes' and policyname = 'notes_owner_all'),
  1,
  'notes has the owner-only policy'
);

-- ---------------------------------------------------------------------------
-- 2. updated_at is owned by the server
-- ---------------------------------------------------------------------------

update public.notes set title = 'Alice note', updated_at = '2000-01-01T00:00:00Z' where id = 'note-a';
select ok(
  (select updated_at > now() - interval '1 minute' from public.notes where id = 'note-a'),
  'UPDATE stamps updated_at with the server clock'
);

insert into public.notes (id, user_id, title, updated_at)
values ('note-trigger', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Trigger probe', '2000-01-01T00:00:00Z');
select ok(
  (select updated_at > now() - interval '1 minute' from public.notes where id = 'note-trigger'),
  'INSERT stamps updated_at with the server clock'
);
delete from public.notes where id = 'note-trigger';

-- ---------------------------------------------------------------------------
-- 3. Signed in as A
-- ---------------------------------------------------------------------------

set local role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated"}',
  true
);

select is((select count(*)::int from public.notes), 1, 'notes: A sees only her own rows');
select is((select count(*)::int from public.verses), 1, 'verses: A sees only her own rows');
select is((select count(*)::int from public.prayers), 1, 'prayers: A sees only her own rows');
select is((select count(*)::int from public.tasks), 1, 'tasks: A sees only her own rows');
select is((select count(*)::int from public.highlights), 1, 'highlights: A sees only her own rows');
select is((select count(*)::int from public.plans), 1, 'plans: A sees only her own rows');
select is((select count(*)::int from public.activity), 1, 'activity: A sees only her own rows');
select is((select count(*)::int from public.marks), 1, 'marks: A sees only her own legacy rows');
select is((select count(*)::int from public.profiles), 1, 'profiles: A sees only her own profile');
select is((select count(*)::int from public.ai_usage), 1, 'ai_usage: A sees only her own usage');

select is(
  (select count(*)::int from (
    select id from public.notes where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    union all select id from public.verses where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    union all select id from public.prayers where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    union all select id from public.tasks where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    union all select id from public.highlights where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    union all select id from public.plans where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    union all select id from public.activity where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  ) foreign_rows),
  0,
  'A cannot read any of B''s synced rows'
);
select is(
  (select count(*)::int from public.notes where id = 'note-b'),
  0,
  'A cannot read B''s note by id'
);

select lives_ok(
  $$ insert into public.notes (id, user_id, title) values ('note-a2', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Second note') $$,
  'A can insert her own note'
);
select lives_ok(
  $$ update public.notes set title = 'Alice edited' where id = 'note-a' $$,
  'A can update her own note'
);

select throws_ok(
  $$ insert into public.notes (id, user_id, title) values ('spoof-note', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Spoof') $$,
  '42501', null, 'A cannot insert a note for B'
);
select throws_ok(
  $$ insert into public.verses (id, user_id, ref) values ('spoof-verse', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'John 1:1') $$,
  '42501', null, 'A cannot insert a verse for B'
);
select throws_ok(
  $$ insert into public.prayers (id, user_id, topic) values ('spoof-prayer', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Spoof') $$,
  '42501', null, 'A cannot insert a prayer for B'
);
select throws_ok(
  $$ insert into public.tasks (id, user_id, title) values ('spoof-task', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Spoof') $$,
  '42501', null, 'A cannot insert a task for B'
);
select throws_ok(
  $$ insert into public.highlights (id, user_id, book, chapter, verse) values ('spoof-hl', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'John', 1, 1) $$,
  '42501', null, 'A cannot insert a highlight for B'
);
select throws_ok(
  $$ insert into public.plans (id, user_id, title) values ('spoof-plan', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Spoof') $$,
  '42501', null, 'A cannot insert a plan for B'
);
select throws_ok(
  $$ insert into public.activity (id, user_id, day, bits) values ('spoof-act', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '2026-06-02', 1) $$,
  '42501', null, 'A cannot insert activity for B'
);
select throws_ok(
  $$ insert into public.marks (id, user_id, ref) values ('spoof-mark', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'bJohn.3.16') $$,
  '42501', null, 'A cannot insert a legacy mark for B'
);

select is_empty(
  $$ update public.notes set title = 'Hacked' where id = 'note-b' returning id $$,
  'A cannot update B''s note'
);
select is_empty(
  $$ delete from public.notes where id = 'note-b' returning id $$,
  'A cannot delete B''s note'
);
select is_empty(
  $$ update public.prayers set topic = 'Hacked' where id = 'prayer-b' returning id $$,
  'A cannot update B''s prayer'
);
select is_empty(
  $$ delete from public.tasks where id = 'task-b' returning id $$,
  'A cannot delete B''s task'
);
select is_empty(
  $$ update public.highlights set color = 'rose' where id = 'hl-b' returning id $$,
  'A cannot update B''s highlight'
);
select is_empty(
  $$ update public.profiles set name = 'Hacked' where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' returning user_id $$,
  'A cannot update B''s profile'
);
select throws_ok(
  $$ insert into public.profiles (user_id, name) values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'Spoof') $$,
  '42501', null, 'A cannot create a profile for another user'
);

select throws_ok(
  $$ insert into public.ai_usage (user_id, feature) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'explain') $$,
  '42501', null, 'users cannot write ai_usage rows'
);

select throws_ok(
  $$ select count(*) from public.contact_requests $$,
  '42501', null, 'contact_requests cannot be read by signed-in users'
);
select throws_ok(
  $$ update public.contact_requests set message = 'x' $$,
  '42501', null, 'contact_requests cannot be updated by signed-in users'
);

select is(
  (select count(*)::int from public.referrals),
  1,
  'referrals: A counts only rows whose referrer is her own code'
);
select is(
  (select count(*)::int from public.referrals where referrer = 'bbbbbbbb'),
  0,
  'referrals: A cannot see B''s referrals'
);
select throws_ok(
  $$ insert into public.referrals (referrer) values ('aaaaaaaa') $$,
  '42501', null, 'referrals: A cannot refer herself'
);
select lives_ok(
  $$ insert into public.referrals (referrer) values ('friend01') $$,
  'referrals: A can record the code that referred her'
);
select is(
  (select count(*)::int from public.referrals),
  1,
  'referrals: rows for other codes stay hidden after insert'
);

-- ---------------------------------------------------------------------------
-- 4. Signed in as B
-- ---------------------------------------------------------------------------

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","role":"authenticated"}',
  true
);

select is(
  (select title from public.notes where id = 'note-b'),
  'Bob note',
  'B''s note was not changed by A'
);
select is(
  (select count(*)::int from (
    select id from public.notes where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select id from public.verses where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select id from public.prayers where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select id from public.tasks where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select id from public.highlights where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select id from public.plans where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select id from public.activity where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  ) foreign_rows),
  0,
  'B cannot read any of A''s synced rows'
);
select is(
  (select count(*)::int from public.profiles where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  0,
  'B cannot read A''s profile'
);
select is(
  (select count(*)::int from public.referrals),
  1,
  'referrals: B counts only his own code'
);

-- ---------------------------------------------------------------------------
-- 5. Anonymous visitor
-- ---------------------------------------------------------------------------

reset role;
set local role anon;
select set_config('request.jwt.claims', '', true);
select set_config('request.jwt.claim.sub', '', true);

select throws_ok(
  $$ select count(*) from public.notes $$,
  '42501', null, 'anon cannot read notes'
);
select throws_ok(
  $$ select count(*) from public.profiles $$,
  '42501', null, 'anon cannot read profiles'
);
select is(
  (select count(*)::int from public.bible_verses where translation = 'P2T'),
  1,
  'anon can read bible_verses'
);
select is(
  (select count(*)::int from public.bible_verses
   where translation = 'P2T' and search_vector @@ to_tsquery('english', 'shepherd')),
  0,
  'bible_verses search_vector only matches its own text'
);
select is(
  (select count(*)::int from public.bible_verses
   where translation = 'P2T' and search_vector @@ to_tsquery('english', 'begotten')),
  1,
  'bible_verses full-text search finds the verse'
);

select lives_ok(
  $$ insert into public.contact_requests (name, email, topic, message) values ('Visitor', 'visitor@example.test', 'Question', 'Hello there') $$,
  'anon can submit a contact request'
);
select throws_ok(
  $$ select count(*) from public.contact_requests $$,
  '42501', null, 'anon cannot read contact requests back'
);
select lives_ok(
  $$ insert into public.referrals (referrer) values ('guest001') $$,
  'anon can record a referral code'
);
select throws_ok(
  $$ insert into public.referrals (referrer) values ('x') $$,
  '42501', null, 'referrals reject malformed codes'
);
select throws_ok(
  $$ insert into public.notes (id, user_id, title) values ('anon-note', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Anon') $$,
  '42501', null, 'anon cannot insert notes'
);
select throws_ok(
  $$ insert into public.bible_verses (translation, book, chapter, verse, text) values ('P2T', 1, 1, 1, 'In the beginning') $$,
  '42501', null, 'clients cannot write bible_verses'
);
select throws_ok(
  $$ select public.delete_my_account() $$,
  '42501', null, 'anon cannot call delete_my_account'
);

-- ---------------------------------------------------------------------------
-- 6. Storage policies, signed in as A
-- ---------------------------------------------------------------------------

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated"}',
  true
);

select is(
  (select count(*)::int from storage.objects where bucket_id = 'attachments'),
  1,
  'storage: A lists only attachment objects under her own folder'
);
select is(
  (select count(*)::int from storage.objects where bucket_id = 'sermon-audio'),
  1,
  'storage: A lists only sermon-audio objects under her own folder'
);
select lives_ok(
  $$ insert into storage.objects (bucket_id, name)
     values ('attachments', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/att-a2') $$,
  'storage: A can upload into her own attachment folder'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name)
     values ('attachments', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/evil') $$,
  '42501', null, 'storage: A cannot upload into B''s attachment folder'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name)
     values ('sermon-audio', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/evil.webm') $$,
  '42501', null, 'storage: A cannot upload into B''s sermon-audio folder'
);
select set_config('storage.allow_delete_query', 'true', true);
select is_empty(
  $$ delete from storage.objects
     where bucket_id = 'attachments'
       and name = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/att-b'
     returning id $$,
  'storage: A cannot delete B''s attachment'
);
select set_config('storage.allow_delete_query', 'false', true);

-- ---------------------------------------------------------------------------
-- 7. delete_my_account() as A
-- ---------------------------------------------------------------------------

select lives_ok(
  $$ select public.delete_my_account() $$,
  'A can delete her own account'
);

reset role;
select set_config('request.jwt.claims', '', true);
select set_config('request.jwt.claim.sub', '', true);

select is(
  (select count(*)::int from auth.users where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  0,
  'delete_my_account removes the auth user'
);
select is(
  (select count(*)::int from auth.users where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  1,
  'delete_my_account leaves other users alone'
);
select is(
  (select count(*)::int from (
    select id from public.notes where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select id from public.verses where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select id from public.prayers where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select id from public.tasks where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select id from public.marks where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select id from public.highlights where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select id from public.plans where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select id from public.activity where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select user_id::text from public.profiles where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select id::text from public.ai_usage where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  ) remaining_rows),
  0,
  'delete_my_account removes every row owned by the caller'
);
select is(
  (select count(*)::int from public.notes where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
  + (select count(*)::int from public.verses where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
  + (select count(*)::int from public.prayers where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
  + (select count(*)::int from public.tasks where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
  + (select count(*)::int from public.highlights where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
  + (select count(*)::int from public.plans where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
  + (select count(*)::int from public.activity where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
  + (select count(*)::int from public.profiles where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
  + (select count(*)::int from public.ai_usage where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  9,
  'delete_my_account leaves B''s data intact'
);
select is(
  (select count(*)::int from storage.objects
   where name like 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/%'),
  0,
  'delete_my_account removes the caller''s storage objects'
);
select is(
  (select count(*)::int from storage.objects
   where bucket_id = 'attachments'
     and name like 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/%'),
  1,
  'delete_my_account leaves other users'' attachments alone'
);
select is(
  (select count(*)::int from storage.objects
   where bucket_id = 'sermon-audio'
     and name like 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/%'),
  1,
  'delete_my_account leaves other users'' sermon audio alone'
);

select * from finish();
rollback;
