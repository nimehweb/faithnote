-- Faith Note — Phase 5 session columns (pgTAP)

begin;

select no_plan();

select has_column('public', 'ai_suggestions', 'title', 'ai_suggestions has a title column');
select has_column('public', 'sermons', 'summary', 'sermons has a summary column');

select ok(
  (select relrowsecurity from pg_class where oid = 'public.ai_suggestions'::regclass),
  'ai_suggestions still has RLS enabled'
);
select ok(
  (select relrowsecurity from pg_class where oid = 'public.sermons'::regclass),
  'sermons still has RLS enabled'
);
select ok(
  (select relrowsecurity from pg_class where oid = 'public.transcripts'::regclass),
  'transcripts still has RLS enabled'
);

select * from finish();
rollback;
