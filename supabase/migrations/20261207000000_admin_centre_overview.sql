-- The admin centre, part 2: the figures behind the Overview and Users pages,
-- and a cap on how many timings one account can record.
--
-- Every admin_* function is security definer and refuses (42501) anyone who
-- isn't an admin (is_admin()), logged-out callers included. They return
-- names, sign-up methods, dates, counts and timing percentiles: never email
-- addresses, songs, captions, comment text, or whether a particular person
-- has picked for the upcoming reveal (only the total).

-- --- Admins only ---------------------------------------------------------------

create function private.require_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
end;
$$;

revoke all on function private.require_admin() from public, anon, authenticated;

-- --- Daily active users ----------------------------------------------------------

-- One row per Brisbane date from p_from to p_to (inclusive): who was active
-- and how many visits they made, with zeros for empty days. p_from null
-- starts at the earliest recorded day (or p_to if there's none).
create function public.admin_daily_activity(p_from date, p_to date)
returns table (day date, active_users integer, visits integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  first_day date := p_from;
begin
  perform private.require_admin();
  if p_to is null then
    raise exception 'An end date is needed' using errcode = '22023';
  end if;
  if first_day is null then
    select coalesce(least(min(activity_days.day), p_to), p_to) into first_day from public.activity_days;
  end if;
  if p_to < first_day or p_to - first_day > 3660 then
    raise exception 'The range must run forwards, over at most 3660 days' using errcode = '22023';
  end if;

  return query
    select dates.day::date,
           count(activity_days.user_id)::integer,
           coalesce(sum(activity_days.visits), 0)::integer
      from generate_series(first_day, p_to, interval '1 day') as dates (day)
      left join public.activity_days on activity_days.day = dates.day::date
      group by dates.day
      order by dates.day;
end;
$$;

comment on function public.admin_daily_activity(date, date) is
  'Admins only: active users and visits per Brisbane date, zeros for empty days.';

-- --- Totals ------------------------------------------------------------------------

create function public.admin_user_totals()
returns table (total_users integer, new_users_7d integer, new_users_30d integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_admin();
  return query
    select count(*)::integer,
           (count(*) filter (where profiles.created_at >= now() - interval '7 days'))::integer,
           (count(*) filter (where profiles.created_at >= now() - interval '30 days'))::integer
      from public.profiles;
end;
$$;

comment on function public.admin_user_totals() is
  'Admins only: every account, and those created in the last 7 and 30 days.';

-- --- Who picked ------------------------------------------------------------------

-- The accounts that could pick for a reveal (created at or before it, or now
-- if it's still to come) and how many of them did. Counts only.
create function public.admin_pick_rate(p_reveal_at timestamptz)
returns table (eligible integer, picked integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_admin();
  return query
    select count(*)::integer,
           (count(*) filter (where exists (
             select 1 from public.picks
              where picks.user_id = profiles.id and picks.reveal_at = p_reveal_at
           )))::integer
      from public.profiles
      where profiles.created_at <= least(p_reveal_at, now());
end;
$$;

comment on function public.admin_pick_rate(timestamptz) is
  'Admins only: accounts eligible for a reveal and how many picked. Counts only, never who or what.';

-- --- The users list -----------------------------------------------------------------

create function public.admin_users()
returns table (
  user_id uuid,
  display_name text,
  sign_up_method text,
  created_at timestamptz,
  last_seen_at timestamptz,
  visits_7d integer,
  visits_30d integer,
  friends integer,
  groups integer,
  picks integer,
  likes integer,
  comments integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  today date := (now() at time zone 'Australia/Brisbane')::date;
begin
  perform private.require_admin();
  return query
    select profiles.id,
           profiles.display_name,
           coalesce(users.raw_app_meta_data ->> 'provider', 'email'),
           profiles.created_at,
           activity.last_seen_at,
           coalesce(activity.visits_7d, 0)::integer,
           coalesce(activity.visits_30d, 0)::integer,
           (select count(*) from public.friendships where friendships.user_id = profiles.id)::integer,
           (select count(*) from public.group_members where group_members.user_id = profiles.id)::integer,
           -- Revealed weeks only, so this never shows who's picked for the next one.
           (select count(*) from public.picks as pick
             where pick.user_id = profiles.id and pick.reveal_at <= now())::integer,
           (select count(*) from public.likes as liked where liked.user_id = profiles.id)::integer,
           (select count(*) from public.comments as written where written.user_id = profiles.id)::integer
      from public.profiles
      left join auth.users on users.id = profiles.id
      left join lateral (
        select max(activity_days.last_seen_at) as last_seen_at,
               sum(activity_days.visits) filter (where activity_days.day > today - 7) as visits_7d,
               sum(activity_days.visits) filter (where activity_days.day > today - 30) as visits_30d
          from public.activity_days
          where activity_days.user_id = profiles.id
      ) as activity on true
      order by profiles.created_at desc, profiles.id;
end;
$$;

comment on function public.admin_users() is
  'Admins only: one row per account with sign-up method, dates and counts. Never email addresses or songs.';

-- --- Timing percentiles ----------------------------------------------------------------

-- Per kind with any timing since p_since: successful samples, failures, and
-- the successful timings' p50/p90/p95/p99 (continuous, rounded; null if none).
create function public.admin_timing_summary(p_since timestamptz)
returns table (kind text, samples integer, failures integer, p50 integer, p90 integer, p95 integer, p99 integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_admin();
  return query
    select timings.kind,
           (count(*) filter (where timings.ok))::integer,
           (count(*) filter (where not timings.ok))::integer,
           round(percentile_cont(0.50) within group (order by timings.ms) filter (where timings.ok))::integer,
           round(percentile_cont(0.90) within group (order by timings.ms) filter (where timings.ok))::integer,
           round(percentile_cont(0.95) within group (order by timings.ms) filter (where timings.ok))::integer,
           round(percentile_cont(0.99) within group (order by timings.ms) filter (where timings.ok))::integer
      from public.timings
      where timings.recorded_at >= p_since
      group by timings.kind
      order by timings.kind;
end;
$$;

comment on function public.admin_timing_summary(timestamptz) is
  'Admins only: per timing kind since a time, successful samples, failures and rounded p50/p90/p95/p99.';

-- Callable by logged-in people (each refuses non-admins itself), never by
-- logged-out visitors.
revoke all on function public.admin_daily_activity(date, date) from public, anon;
revoke all on function public.admin_user_totals() from public, anon;
revoke all on function public.admin_pick_rate(timestamptz) from public, anon;
revoke all on function public.admin_users() from public, anon;
revoke all on function public.admin_timing_summary(timestamptz) from public, anon;
grant execute on function public.admin_daily_activity(date, date) to authenticated;
grant execute on function public.admin_user_totals() to authenticated;
grant execute on function public.admin_pick_rate(timestamptz) to authenticated;
grant execute on function public.admin_users() to authenticated;
grant execute on function public.admin_timing_summary(timestamptz) to authenticated;

-- --- The cap on timings --------------------------------------------------------------------

-- Stores a batch of 1 to 20 timings for the caller, and returns how many.
-- Each event is { kind, ms, ok, detail? }; anything else in an event (such as
-- a user_id) is ignored. One bad event refuses the whole batch. A batch that
-- would take the caller past 200 timings in the last hour is refused too
-- (54000), so one account can't flood the table; normal use is a few dozen
-- a day.
create or replace function public.record_timings(p_events jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  event jsonb;
  stored integer;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array'
     or jsonb_array_length(p_events) not between 1 and 20 then
    raise exception 'Timings come as a list of 1 to 20 events' using errcode = '22023';
  end if;

  -- One batch at a time per person, so the cap can't be dodged by sending
  -- several at once.
  perform pg_advisory_xact_lock(hashtextextended('record_timings:' || me::text, 0));
  if (select count(*) from public.timings
        where timings.user_id = me and timings.recorded_at > now() - interval '1 hour')
     + jsonb_array_length(p_events) > 200 then
    raise exception 'Too many timings in the last hour' using errcode = '54000';
  end if;

  for event in select value from jsonb_array_elements(p_events) loop
    if jsonb_typeof(event) <> 'object'
       or jsonb_typeof(event -> 'kind') is distinct from 'string'
       or (event ->> 'kind') not in (
         'song-search', 'people-search', 'preview-start', 'page-ttfb', 'page-fcp', 'page-lcp',
         'song-search-server', 'people-search-server', 'deezer-preview-server'
       )
       or jsonb_typeof(event -> 'ms') is distinct from 'number'
       or (event ->> 'ms')::numeric not between 0 and 120000
       or (event ->> 'ms')::numeric <> trunc((event ->> 'ms')::numeric)
       or jsonb_typeof(event -> 'ok') is distinct from 'boolean'
       or not (
         coalesce(jsonb_typeof(event -> 'detail'), 'null') = 'null'
         or (jsonb_typeof(event -> 'detail') = 'string' and (event ->> 'detail') ~ '^[a-z0-9-]{1,32}$')
       )
    then
      raise exception 'Not a valid timing: %', left(event::text, 200) using errcode = '22023';
    end if;
  end loop;

  insert into public.timings (user_id, kind, ms, ok, detail)
    select me,
           value ->> 'kind',
           (value ->> 'ms')::numeric::integer, -- 5.0 is a whole number too
           (value ->> 'ok')::boolean,
           value ->> 'detail'
      from jsonb_array_elements(p_events);
  get diagnostics stored = row_count;
  return stored;
end;
$$;

-- Let the Data API see the new functions straight away.
notify pgrst, 'reload schema';
