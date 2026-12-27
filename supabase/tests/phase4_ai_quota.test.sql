-- Faith Note — Phase 4 AI quota tests (pgTAP)
--
-- Runs in one rolled-back transaction against the hosted database. Creates its own auth
-- user and test features so it does not depend on production usage rows.

begin;

select no_plan();

insert into auth.users
  (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
   confirmation_token, recovery_token, email_change_token_new, email_change,
   raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'quota-c@example.test', '', now(),
   '', '', '', '', '{}'::jsonb, '{}'::jsonb, now(), now());

insert into public.ai_quota_limits (feature, daily_units, unit_label) values
  ('test_feat', 5, 'units'),
  ('test_feat2', 100, 'units')
on conflict (feature) do update
  set daily_units = excluded.daily_units, unit_label = excluded.unit_label;

-- ---------------------------------------------------------------------------
-- Schema and privileges
-- ---------------------------------------------------------------------------

select has_column('public', 'ai_usage', 'units', 'ai_usage has a units column');

select is(
  (select count(*)::int from information_schema.columns
   where table_schema = 'public' and table_name = 'ai_usage'
     and column_name in ('transcript', 'text', 'content', 'audio')),
  0,
  'ai_usage stores no content columns'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.ai_quota_limits'::regclass),
  'ai_quota_limits has RLS enabled'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.ai_ip_usage'::regclass),
  'ai_ip_usage has RLS enabled'
);

select is(
  (select count(*)::int from pg_policies
   where schemaname = 'public' and tablename in ('ai_quota_limits', 'ai_ip_usage')),
  0,
  'quota tables have no client policies'
);

select ok(
  not has_function_privilege('anon', 'public.consume_ai_quota(uuid, text, numeric, text, integer, integer, numeric, text, integer, integer)', 'execute'),
  'anon cannot call consume_ai_quota'
);

select ok(
  not has_function_privilege('authenticated', 'public.consume_ai_quota(uuid, text, numeric, text, integer, integer, numeric, text, integer, integer)', 'execute'),
  'authenticated users cannot call consume_ai_quota directly'
);

select ok(
  has_function_privilege('service_role', 'public.consume_ai_quota(uuid, text, numeric, text, integer, integer, numeric, text, integer, integer)', 'execute'),
  'service_role can call consume_ai_quota'
);

select ok(
  has_function_privilege('service_role', 'public.get_ai_usage(uuid)', 'execute'),
  'service_role can call get_ai_usage'
);

select ok(
  not has_function_privilege('anon', 'public.get_ai_usage(uuid)', 'execute'),
  'anon cannot call get_ai_usage'
);

-- ---------------------------------------------------------------------------
-- Behaviour as the Worker (service_role)
-- ---------------------------------------------------------------------------

set local role service_role;

select is(
  (select allowed from public.consume_ai_quota('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'nope_feature', 1)),
  false,
  'unknown feature is refused'
);

select is(
  (select reason from public.consume_ai_quota('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'nope_feature', 1)),
  'unknown_feature',
  'unknown feature reason is reported'
);

select is(
  (select allowed from public.consume_ai_quota(null, 'test_feat', 1)),
  false,
  'missing user is refused'
);

select results_eq(
  $$ select allowed, used, quota_limit, remaining
     from public.consume_ai_quota('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'test_feat', 2) $$,
  $$ values (true, 2.0::numeric, 5.0::numeric, 3.0::numeric) $$,
  'first request within the limit is allowed and counted'
);

select is(
  (select allowed from public.consume_ai_quota('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'test_feat', 2)),
  true,
  'second request still within the limit'
);

select results_eq(
  $$ select allowed, reason, used, remaining
     from public.consume_ai_quota('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'test_feat', 2) $$,
  $$ values (false, 'user_daily_limit'::text, 4.0::numeric, 1.0::numeric) $$,
  'request over the daily limit is refused with the remaining amount'
);

select is(
  (select count(*)::int from public.ai_usage
   where user_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' and feature = 'test_feat'),
  2,
  'refused requests are not recorded'
);

select is(
  (select allowed from public.consume_ai_quota('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'test_feat', 1)),
  true,
  'remaining quota can still be used'
);

select is(
  (select remaining from public.consume_ai_quota('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'test_feat', 1)),
  0.0::numeric,
  'remaining is zero at the limit'
);

-- IP fixed-window limit: 2 requests per window.
select is(
  (select allowed from public.consume_ai_quota('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'test_feat2', 1, 'm', 0, 0, 0, 'ip-hash-test', 2, 3600)),
  true,
  'IP request 1 allowed'
);

select is(
  (select ip_remaining from public.consume_ai_quota('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'test_feat2', 1, 'm', 0, 0, 0, 'ip-hash-test', 2, 3600)),
  0,
  'IP remaining decrements to zero'
);

select results_eq(
  $$ select allowed, reason
     from public.consume_ai_quota('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'test_feat2', 1, 'm', 0, 0, 0, 'ip-hash-test', 2, 3600) $$,
  $$ values (false, 'ip_rate_limit'::text) $$,
  'third request from the same IP hash is refused'
);

select is(
  (select allowed from public.consume_ai_quota('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'test_feat2', 1, 'm', 0, 0, 0, 'other-ip-hash', 2, 3600)),
  true,
  'a different IP hash has its own window'
);

-- Usage summary
select results_eq(
  $$ select feature, quota_limit, used, remaining
     from public.get_ai_usage('cccccccc-cccc-4ccc-8ccc-cccccccccccc')
     where feature = 'test_feat' $$,
  $$ values ('test_feat'::text, 5.0::numeric, 5.0::numeric, 0.0::numeric) $$,
  'get_ai_usage reports today''s totals'
);

select is(
  (select count(*)::int from public.get_ai_usage('cccccccc-cccc-4ccc-8ccc-cccccccccccc')),
  (select count(*)::int from public.ai_quota_limits),
  'get_ai_usage returns one row per configured feature'
);

select ok(
  (select bool_and(reset_at > now()) from public.get_ai_usage('cccccccc-cccc-4ccc-8ccc-cccccccccccc')),
  'reset_at is in the future for every feature'
);

select is(
  (select count(*)::int from public.get_ai_usage('cccccccc-cccc-4ccc-8ccc-cccccccccccc')
   where feature in ('transcribe', 'suggest', 'ask')),
  3,
  'the three default features are configured'
);

select is(
  (select quota_limit from public.get_ai_usage('cccccccc-cccc-4ccc-8ccc-cccccccccccc') where feature = 'transcribe'),
  5400.0::numeric,
  'transcribe defaults to 90 minutes of audio a day'
);

reset role;

-- ---------------------------------------------------------------------------
-- Clients cannot read or write the quota tables
-- ---------------------------------------------------------------------------

set local role authenticated;
select set_config('request.jwt.claim.sub', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', true);

select throws_ok(
  $$ select * from public.ai_quota_limits $$,
  '42501', null, 'clients cannot read ai_quota_limits'
);

select throws_ok(
  $$ select * from public.ai_ip_usage $$,
  '42501', null, 'clients cannot read ai_ip_usage'
);

select throws_ok(
  $$ select public.consume_ai_quota('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'ask', 1) $$,
  '42501', null, 'clients cannot call consume_ai_quota'
);

reset role;

select * from finish();
rollback;
