-- When people use Radia: the heatmap on the admin centre's Overview.
--
-- - activity_hours: which hours of which Brisbane dates each person opened
--   Radia or came back to it. One row per person per hour, kept for good (the
--   heatmap's "All time" needs it). Nobody reads or writes it through the API:
--   only record_visit() (for the caller) and admin_usage_heatmap() do. It
--   starts empty, as activity_days never held the hour.
-- - record_visit() now also records the hour. Nothing else about it changes.
-- - admin_usage_heatmap(): admins only. How many different people visited,
--   first saved a pick, or answered the Midweek Mix, by weekday and hour.
--   Counts only, and never a pick for a reveal still to come.

-- --- Recording the hour ------------------------------------------------------------

create table public.activity_hours (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null, -- the date in Australia/Brisbane
  hour smallint not null check (hour between 0 and 23), -- and the hour there
  primary key (user_id, day, hour)
);

comment on table public.activity_hours is
  'The hours of each Brisbane date a person opened Radia or came back to it, once each. Written only by record_visit(); read only by admin_usage_heatmap().';

create index activity_hours_day_idx on public.activity_hours (day);

alter table public.activity_hours enable row level security;
revoke all on table public.activity_hours from anon, authenticated;
grant all on table public.activity_hours to service_role;

-- As before (20261206200000_admin_centre_collect.sql), plus the last insert:
-- a return within 30 minutes isn't a new visit, but still counts for its hour.
create or replace function public.record_visit()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  seen_now timestamptz := now();
  today date := (now() at time zone 'Australia/Brisbane')::date;
  last_seen timestamptz;
  new_visit integer;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  -- One at a time per person, so two tabs opening together count once.
  perform pg_advisory_xact_lock(hashtextextended('record_visit:' || me::text, 0));

  select max(activity_days.last_seen_at) into last_seen
    from public.activity_days
    where activity_days.user_id = me;
  new_visit := case
    when last_seen is null or last_seen <= seen_now - interval '30 minutes' then 1
    else 0
  end;

  insert into public.activity_days as days (user_id, day, visits, last_seen_at)
    values (me, today, new_visit, seen_now)
    on conflict (user_id, day) do update
      set visits = days.visits + excluded.visits,
          last_seen_at = greatest(days.last_seen_at, excluded.last_seen_at);

  insert into public.activity_hours (user_id, day, hour)
    values (me, today, extract(hour from seen_now at time zone 'Australia/Brisbane')::smallint)
    on conflict (user_id, day, hour) do nothing;
end;
$$;

comment on function public.record_visit() is
  'Records that the caller is using the app: a new visit after 30+ minutes away, otherwise the same one, and the Brisbane hour either way. Acts on the caller''s own activity_days and activity_hours only.';

-- --- The figures --------------------------------------------------------------------

-- 168 rows, by weekday (1 Monday to 7 Sunday) then hour (0 to 23), zeros
-- included. Each person counts once per row and column, however often they did
-- it between p_from and p_to (Brisbane dates, both included; p_from null means
-- no start). visits_since is the first recorded day of all, null before any.
create function public.admin_usage_heatmap(p_from date, p_to date)
returns table (weekday integer, hour integer, visitors integer, pickers integer, mix_answerers integer, visits_since date)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_admin();
  if p_to is null then
    raise exception 'An end date is needed' using errcode = '22023';
  end if;
  if p_from > p_to then
    raise exception 'The range must run forwards' using errcode = '22023';
  end if;

  return query
    with happened as (
      select 'visit' as kind, visit.user_id, visit.day + make_interval(hours => visit.hour::integer) as at
        from public.activity_hours as visit
      union all
      -- When each pick was first saved. Never one that's still to be revealed.
      select 'pick', pick.user_id, pick.created_at at time zone 'Australia/Brisbane'
        from public.picks as pick
        where pick.reveal_at <= now()
      union all
      select 'mix', answer.user_id, answer.created_at at time zone 'Australia/Brisbane'
        from public.mix_answers as answer
    ),
    counts as (
      select extract(isodow from happened.at)::integer as on_weekday,
             extract(hour from happened.at)::integer as at_hour,
             count(distinct happened.user_id) filter (where happened.kind = 'visit') as visited,
             count(distinct happened.user_id) filter (where happened.kind = 'pick') as picked,
             count(distinct happened.user_id) filter (where happened.kind = 'mix') as answered
        from happened
        where happened.at < p_to + 1
          and (p_from is null or happened.at >= p_from)
        group by 1, 2
    )
    select weekdays.n,
           hours.n,
           coalesce(counts.visited, 0)::integer,
           coalesce(counts.picked, 0)::integer,
           coalesce(counts.answered, 0)::integer,
           (select min(activity_hours.day) from public.activity_hours)
      from generate_series(1, 7) as weekdays (n)
      cross join generate_series(0, 23) as hours (n)
      left join counts on counts.on_weekday = weekdays.n and counts.at_hour = hours.n
      order by weekdays.n, hours.n;
end;
$$;

comment on function public.admin_usage_heatmap(date, date) is
  'Admins only: how many different people visited, first saved a pick (revealed weeks only) or answered the Midweek Mix, by Brisbane weekday and hour. Counts only, never who or what.';

revoke all on function public.admin_usage_heatmap(date, date) from public, anon;
grant execute on function public.admin_usage_heatmap(date, date) to authenticated, service_role;

-- Let the Data API see the new table and function straight away.
notify pgrst, 'reload schema';
