-- Playback tracking for the admin centre: how many song previews people play.
--
-- - playback_days: one row per person per Brisbane date, with how many
--   previews they started that day. Which song was played is never stored.
--   Written only by record_playback(), for the caller. Kept for good.
-- - admin_daily_playbacks and admin_playback_months: the Overview's Playbacks
--   chart and "Playbacks this month" card. Admins only, like the other admin_*
--   functions.
-- - admin_users gains a playbacks column (all time), for the Users table.
--
-- Nobody reads or writes playback_days through the API, their own rows
-- included (as with activity_days).

-- --- Playbacks ------------------------------------------------------------------

create table public.playback_days (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null, -- the date in Australia/Brisbane
  plays integer not null default 0 check (plays between 0 and 200),
  primary key (user_id, day)
);

comment on table public.playback_days is
  'One row per person per Brisbane date they played a preview: how many they started (at most 200 a day). Never which song. Written only by record_playback().';

create index playback_days_day_idx on public.playback_days (day);

alter table public.playback_days enable row level security;
revoke all on table public.playback_days from anon, authenticated;
grant all on table public.playback_days to service_role;

-- A preview started playing from its start (POST /api/playbacks). Adds 1 to
-- the caller's count for today's Brisbane date, up to 200 a day; beyond that
-- the call is accepted but not counted, so one account can't inflate the
-- figures. "on conflict do update" locks the row, so calls at the same moment
-- each add 1.
create function public.record_playback()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  today date := (now() at time zone 'Australia/Brisbane')::date;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  insert into public.playback_days as days (user_id, day, plays)
    values (me, today, 1)
    on conflict (user_id, day) do update
      set plays = days.plays + 1
      where days.plays < 200;
end;
$$;

comment on function public.record_playback() is
  'Records that the caller started a preview: adds 1 to their playback_days row for today (Brisbane), at most 200 a day. Acts on the caller''s own row only.';

revoke all on function public.record_playback() from public, anon;
grant execute on function public.record_playback() to authenticated;

-- --- Plays per day ---------------------------------------------------------------

-- One row per Brisbane date from p_from to p_to (inclusive) with everyone's
-- plays, zeros for empty days. p_from null starts at the first day with a
-- playback (or p_to if there's none), at most 999 days back, so the answer
-- fits the Data API's 1 000-row answers (as admin_daily_activity does).
create function public.admin_daily_playbacks(p_from date, p_to date)
returns table (day date, plays integer)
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
    select greatest(coalesce(least(min(playback_days.day), p_to), p_to), p_to - 999)
      into first_day
      from public.playback_days;
  end if;
  if p_to < first_day or p_to - first_day > 3660 then
    raise exception 'The range must run forwards, over at most 3660 days' using errcode = '22023';
  end if;

  return query
    select dates.day::date,
           coalesce(sum(playback_days.plays), 0)::integer
      from generate_series(first_day, p_to, interval '1 day') as dates (day)
      left join public.playback_days on playback_days.day = dates.day::date
      group by dates.day
      order by dates.day;
end;
$$;

comment on function public.admin_daily_playbacks(date, date) is
  'Admins only: everyone''s preview plays per Brisbane date, zeros for empty days.';

-- --- This month and last month -------------------------------------------------------

-- Everyone's plays in the calendar month containing p_today, up to and
-- including p_today, and in the whole of the month before.
create function public.admin_playback_months(p_today date)
returns table (this_month integer, last_month integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  month_start date;
  last_month_start date;
begin
  perform private.require_admin();
  if p_today is null then
    raise exception 'A date is needed' using errcode = '22023';
  end if;
  month_start := date_trunc('month', p_today)::date;
  last_month_start := (month_start - interval '1 month')::date;

  return query
    select coalesce(sum(playback_days.plays) filter (where playback_days.day >= month_start), 0)::integer,
           coalesce(sum(playback_days.plays) filter (where playback_days.day < month_start), 0)::integer
      from public.playback_days
      where playback_days.day >= last_month_start and playback_days.day <= p_today;
end;
$$;

comment on function public.admin_playback_months(date) is
  'Admins only: everyone''s preview plays this calendar month so far (up to p_today) and in the whole of last month.';

revoke all on function public.admin_daily_playbacks(date, date) from public, anon;
revoke all on function public.admin_playback_months(date) from public, anon;
grant execute on function public.admin_daily_playbacks(date, date) to authenticated;
grant execute on function public.admin_playback_months(date) to authenticated;

-- --- The users list, with playbacks ----------------------------------------------------

-- Its columns change, so it's dropped and made again (with its grants).
drop function public.admin_users();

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
  comments integer,
  playbacks integer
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
           (select count(*) from public.comments as written where written.user_id = profiles.id)::integer,
           (select coalesce(sum(played.plays), 0) from public.playback_days as played
             where played.user_id = profiles.id)::integer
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
  'Admins only: one row per account with sign-up method, dates and counts (playbacks included). Never email addresses or songs.';

revoke all on function public.admin_users() from public, anon;
grant execute on function public.admin_users() to authenticated;
