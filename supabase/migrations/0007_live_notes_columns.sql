-- Faith Note — Phase 5: columns for live Smart Notes sessions
--
-- ai_suggestions gains a short `title` (the AI returns a label + a sentence); sermons gains
-- an optional `summary` for the rolling summary of the session. Both tables already exist
-- with owner-only RLS from migration 0001; the app writes them locally in Dexie and syncs
-- them once the sync adapters include these tables.

begin;

alter table public.ai_suggestions
  add column if not exists title text not null default '';

alter table public.sermons
  add column if not exists summary text not null default '';

comment on column public.ai_suggestions.title is 'Short label shown above the suggestion text.';
comment on column public.sermons.summary is 'Rolling AI summary of the sermon session.';

commit;
