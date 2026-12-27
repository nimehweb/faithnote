-- Faith Note — Phase 4: AI usage quotas for the Cloudflare Worker
--
-- The Worker is the only caller (it holds the service-role key). It verifies the user's
-- Supabase JWT, then calls consume_ai_quota() once per AI request to enforce a per-user
-- daily limit and a per-IP fixed-window rate limit in one atomic round trip. Nothing about
-- the user's content is stored: only feature, model, units, token counts and neuron cost.
--
--   select * from public.consume_ai_quota(
--     p_user_id => '…', p_feature => 'suggest', p_units => 1,
--     p_model => '@cf/zai-org/glm-4.7-flash', p_ip_hash => '…', p_ip_limit => 120);

begin;

-- Quota units per usage row (audio seconds for transcribe, requests for suggest/ask).
alter table public.ai_usage
  add column if not exists units numeric(12, 3) not null default 0;

create index if not exists ai_usage_user_feature_idx
  on public.ai_usage (user_id, feature, created_at);

-- Per-feature daily allowance. Edit these rows to change the free tier without a deploy.
create table if not exists public.ai_quota_limits (
  feature text primary key,
  daily_units numeric(12, 3) not null check (daily_units >= 0),
  unit_label text not null default '',
  updated_at timestamptz not null default now()
);

insert into public.ai_quota_limits (feature, daily_units, unit_label) values
  ('transcribe', 5400, 'seconds of audio'),  -- 90 minutes of sermon audio per day
  ('suggest', 300, 'requests'),              -- AI suggestions while taking notes
  ('ask', 60, 'requests')                    -- Faith AI study questions
on conflict (feature) do update
  set daily_units = excluded.daily_units,
      unit_label = excluded.unit_label,
      updated_at = now();

-- Per-IP fixed-window counters. Keys are HMAC hashes, never raw IP addresses.
create table if not exists public.ai_ip_usage (
  ip_hash text not null,
  window_start timestamptz not null,
  requests integer not null default 0,
  primary key (ip_hash, window_start)
);

create index if not exists ai_ip_usage_window_idx on public.ai_ip_usage (window_start);

-- Lock both tables down: RLS on, no policies, no grants to API roles. The service role
-- bypasses RLS, so only the Worker can read or write them.
alter table public.ai_quota_limits enable row level security;
alter table public.ai_ip_usage enable row level security;

revoke all on table public.ai_quota_limits, public.ai_ip_usage from public, anon, authenticated;
grant all on table public.ai_quota_limits, public.ai_ip_usage to service_role;
grant select, insert on table public.ai_usage to service_role;

-- ---------------------------------------------------------------------------
-- consume_ai_quota(): check IP limit → check user daily limit → record usage
-- ---------------------------------------------------------------------------

create or replace function public.consume_ai_quota(
  p_user_id uuid,
  p_feature text,
  p_units numeric default 1,
  p_model text default '',
  p_input_tokens integer default 0,
  p_output_tokens integer default 0,
  p_neurons numeric default 0,
  p_ip_hash text default null,
  p_ip_limit integer default 0,
  p_ip_window_seconds integer default 3600
)
returns table (
  allowed boolean,
  reason text,
  used numeric,
  quota_limit numeric,
  remaining numeric,
  reset_at timestamptz,
  ip_remaining integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_limit numeric;
  v_used numeric;
  v_day_start timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  v_reset timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc' + interval '1 day';
  v_units numeric := greatest(coalesce(p_units, 0), 0);
  v_window timestamptz;
  v_ip_count integer := 0;
  v_ip_remaining integer := null;
begin
  if p_user_id is null then
    return query select false, 'unauthenticated'::text, 0::numeric, 0::numeric, 0::numeric,
      v_reset, null::integer;
    return;
  end if;

  select l.daily_units into v_limit
    from public.ai_quota_limits l
   where l.feature = p_feature;

  if v_limit is null then
    return query select false, 'unknown_feature'::text, 0::numeric, 0::numeric, 0::numeric,
      v_reset, null::integer;
    return;
  end if;

  -- 1. Per-IP fixed window (hashed IP). Abuse is stopped before it touches user quota.
  if p_ip_hash is not null and p_ip_limit > 0 and p_ip_window_seconds > 0 then
    v_window := to_timestamp(floor(extract(epoch from now()) / p_ip_window_seconds) * p_ip_window_seconds);

    insert into public.ai_ip_usage as t (ip_hash, window_start, requests)
    values (p_ip_hash, v_window, 0)
    on conflict (ip_hash, window_start) do nothing;

    select t.requests into v_ip_count
      from public.ai_ip_usage t
     where t.ip_hash = p_ip_hash
       and t.window_start = v_window
       for update;

    v_ip_remaining := greatest(p_ip_limit - v_ip_count, 0);

    if v_ip_count >= p_ip_limit then
      return query select false, 'ip_rate_limit'::text, 0::numeric, v_limit, 0::numeric,
        v_window + make_interval(secs => p_ip_window_seconds), v_ip_remaining;
      return;
    end if;

    -- Occasionally prune old windows (cheap, indexed).
    if random() < 0.01 then
      delete from public.ai_ip_usage where window_start < now() - interval '1 day';
    end if;
  end if;

  -- 2. Per-user daily limit (UTC day).
  select coalesce(sum(u.units), 0) into v_used
    from public.ai_usage u
   where u.user_id = p_user_id
     and u.feature = p_feature
     and u.created_at >= v_day_start;

  if v_used + v_units > v_limit then
    return query select false, 'user_daily_limit'::text, v_used, v_limit,
      greatest(v_limit - v_used, 0), v_reset, v_ip_remaining;
    return;
  end if;

  -- 3. Allowed: count the IP request and record usage metadata (no content).
  if p_ip_hash is not null and p_ip_limit > 0 and p_ip_window_seconds > 0 then
    update public.ai_ip_usage t
       set requests = t.requests + 1
     where t.ip_hash = p_ip_hash
       and t.window_start = v_window;
    v_ip_remaining := greatest(p_ip_limit - v_ip_count - 1, 0);
  end if;

  insert into public.ai_usage (user_id, feature, model, neurons, input_tokens, output_tokens, units)
  values (
    p_user_id,
    p_feature,
    coalesce(p_model, ''),
    greatest(coalesce(p_neurons, 0), 0),
    greatest(coalesce(p_input_tokens, 0), 0),
    greatest(coalesce(p_output_tokens, 0), 0),
    v_units
  );

  return query select true, null::text, v_used + v_units, v_limit,
    greatest(v_limit - v_used - v_units, 0), v_reset, v_ip_remaining;
end;
$$;

comment on function public.consume_ai_quota(uuid, text, numeric, text, integer, integer, numeric, text, integer, integer) is
  'Atomically enforces the per-IP window and per-user daily AI quota, then records usage metadata. Service role only.';

-- ---------------------------------------------------------------------------
-- get_ai_usage(): today's usage for one user, one row per feature
-- ---------------------------------------------------------------------------

create or replace function public.get_ai_usage(p_user_id uuid)
returns table (
  feature text,
  unit_label text,
  used numeric,
  quota_limit numeric,
  remaining numeric,
  reset_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with day as (
    select date_trunc('day', now() at time zone 'utc') at time zone 'utc' as start_at
  )
  select
    l.feature,
    l.unit_label,
    coalesce(u.used, 0) as used,
    l.daily_units as quota_limit,
    greatest(l.daily_units - coalesce(u.used, 0), 0) as remaining,
    (select d.start_at + interval '1 day' from day d) as reset_at
  from public.ai_quota_limits l
  cross join day d
  left join lateral (
    select sum(a.units) as used
      from public.ai_usage a
     where a.user_id = p_user_id
       and a.feature = l.feature
       and a.created_at >= d.start_at
  ) u on true
  order by l.feature;
$$;

comment on function public.get_ai_usage(uuid) is
  'Per-feature AI usage for today (UTC). Service role only.';

revoke all on function public.consume_ai_quota(uuid, text, numeric, text, integer, integer, numeric, text, integer, integer) from public, anon, authenticated;
revoke all on function public.get_ai_usage(uuid) from public, anon, authenticated;
grant execute on function public.consume_ai_quota(uuid, text, numeric, text, integer, integer, numeric, text, integer, integer) to service_role;
grant execute on function public.get_ai_usage(uuid) to service_role;

commit;
