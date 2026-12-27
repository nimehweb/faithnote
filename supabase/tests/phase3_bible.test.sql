-- Faith Note — Phase 3 Bible search tests (pgTAP)
--
-- Run against a real database inside one rolled-back transaction. Uses its own test
-- translation ('TST') so it does not depend on which public-domain translations have been
-- seeded in production.

begin;

select no_plan();

-- Fixtures inserted as the owner (bypasses RLS).
insert into public.bible_translations (id, name, language, licence, is_public_domain)
values ('TST', 'Test Translation', 'en', 'public-domain', true);

insert into public.bible_verses (translation, book, chapter, verse, text) values
  ('TST', 19, 23, 1, 'The LORD is my shepherd; I shall not want.'),
  ('TST', 19, 23, 2, 'He maketh me to lie down in green pastures: he leadeth me beside the still waters.'),
  ('TST', 43, 3, 16, 'For God so loved the world, that he gave his only begotten Son.'),
  ('TST', 45, 8, 28, 'And we know that all things work together for good to them that love God.');

-- ---------------------------------------------------------------------------
-- Function shape and privileges
-- ---------------------------------------------------------------------------

select has_function(
  'public', 'search_bible', array['text', 'text', 'integer', 'integer'],
  'search_bible(text, text, integer, integer) exists'
);

select ok(
  has_function_privilege('anon', 'public.search_bible(text, text, integer, integer)', 'execute'),
  'anonymous visitors may search the public-domain Bible'
);

select ok(
  has_function_privilege('authenticated', 'public.search_bible(text, text, integer, integer)', 'execute'),
  'signed-in users may search the Bible'
);

-- ---------------------------------------------------------------------------
-- Search as anon
-- ---------------------------------------------------------------------------

set local role anon;

select is(
  (select count(*)::int from public.search_bible('shepherd', 'TST')),
  1,
  'search finds the shepherd verse'
);

select is(
  (select chapter from public.search_bible('shepherd', 'TST') limit 1),
  23,
  'search returns the right chapter'
);

select is(
  (select book from public.search_bible('shepherd', 'TST') limit 1),
  19,
  'search returns the canonical book number'
);

select is(
  (select count(*)::int from public.search_bible('loved the world', 'TST')),
  1,
  'phrase search finds John 3:16'
);

select is(
  (select count(*)::int from public.search_bible('all things work together', 'TST')),
  1,
  'stemmed search finds Romans 8:28'
);

select is(
  (select count(*)::int from public.search_bible('zzzznotinthetext', 'TST')),
  0,
  'nonsense query returns no rows'
);

select is(
  (select count(*)::int from public.search_bible('   ', 'TST')),
  0,
  'blank query returns no rows'
);

select is(
  (select count(*)::int from public.search_bible('shepherd', 'NOPE')),
  0,
  'unknown translation returns no rows'
);

select is(
  (select count(*)::int from public.search_bible('lord', 'TST', 1)),
  1,
  'limit is respected'
);

select is(
  (select count(*)::int from public.search_bible('lord', 'TST', 1000)),
  (select count(*)::int from public.search_bible('lord', 'TST', 100)),
  'limit is clamped to 100'
);

select is(
  (select count(*)::int from public.search_bible('lord', 'TST', 40, 1000)),
  0,
  'offset beyond the result set returns no rows'
);

-- Wildcard characters in the query are stripped from the substring fallback.
select is(
  (select count(*)::int from public.search_bible('%', 'TST')),
  0,
  'percent sign alone is not a wildcard search'
);

reset role;

-- ---------------------------------------------------------------------------
-- Clients still cannot write Bible text
-- ---------------------------------------------------------------------------

set local role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);

select throws_ok(
  $$ update public.bible_verses set text = 'changed' where translation = 'TST' $$,
  '42501', null, 'clients cannot update bible_verses'
);
select throws_ok(
  $$ delete from public.bible_verses where translation = 'TST' $$,
  '42501', null, 'clients cannot delete bible_verses'
);

reset role;

select * from finish();
rollback;
