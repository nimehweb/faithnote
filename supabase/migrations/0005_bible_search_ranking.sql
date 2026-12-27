-- Faith Note — Phase 3: better ranking for single-word searches
--
-- ts_rank alone puts long prophetic passages above short, well-known verses for a query
-- like "shepherd". Order by rank first, then prefer shorter verses (closer to a direct
-- statement of the word) before canonical order. Phrase searches are unaffected because
-- ts_rank already separates them.

begin;

create or replace function public.search_bible(
  p_query text,
  p_translation text default 'KJV',
  p_limit integer default 40,
  p_offset integer default 0
)
returns table (
  book integer,
  chapter integer,
  verse integer,
  "text" text,
  rank real
)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  with q as (
    select
      websearch_to_tsquery('english', coalesce(p_query, '')) as ts,
      nullif(btrim(coalesce(p_query, '')), '') as raw
  ),
  cleaned as (
    select
      ts,
      raw,
      nullif(regexp_replace(coalesce(raw, ''), '[%_\\]', '', 'g'), '') as like_raw
    from q
  )
  select
    v.book,
    v.chapter,
    v.verse,
    v.text,
    case
      when c.ts is not null and v.search_vector @@ c.ts then ts_rank(v.search_vector, c.ts)
      else 0.2::real
    end as rank
  from public.bible_verses v
  cross join cleaned c
  where v.translation = p_translation
    and c.raw is not null
    and (
      (c.ts is not null and v.search_vector @@ c.ts)
      or (c.like_raw is not null and v.text ilike '%' || c.like_raw || '%')
    )
  order by rank desc, length(v.text) asc, v.book, v.chapter, v.verse
  limit greatest(1, least(coalesce(p_limit, 40), 100))
  offset greatest(0, coalesce(p_offset, 0));
$$;

revoke all on function public.search_bible(text, text, integer, integer) from public;
grant execute on function public.search_bible(text, text, integer, integer) to anon, authenticated;

commit;
