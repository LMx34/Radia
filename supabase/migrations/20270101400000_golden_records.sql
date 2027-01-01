-- The golden record (Ben, 1 January 2027): each week, each person gives one to
-- their favourite of the songs other people picked.
--
-- - golden_records: one row per person per reveal (the primary key), so nobody
--   can have two. People never write to it: give_golden_record() and
--   take_back_golden_record() do, always as the caller, until 7 days after the
--   reveal. Who sees a row follows the likes rule, plus you always see your own.
-- - golden_record_counts(): everyone's totals, as numbers only, like
--   post_counts().
-- - golden_record_notifications: who has already been announced on which pick,
--   so a song's owner hears from each person once. It outlives taking a golden
--   record back. Only the two secret-key functions below touch it.
-- - notification_settings.golden_record: its switch, on by default.
-- - The admin_* functions: admins only, counts only.
--
-- Neither table is in the `reporting` views.

create table public.golden_records (
  user_id uuid not null references public.profiles (id) on delete cascade,
  reveal_at timestamptz not null, -- the pick's own, set by give_golden_record()
  pick_id uuid not null references public.picks (id) on delete cascade,
  -- When this week's was first given: moving it keeps it (the daily figures).
  first_given_at timestamptz not null default now(),
  -- When it was given to this pick (the notification's 15 minutes).
  chosen_at timestamptz not null default now(),
  primary key (user_id, reveal_at)
);

comment on table public.golden_records is
  'Each person''s favourite of a reveal''s songs, one per person per reveal. Written only by give_golden_record() and take_back_golden_record().';

create index golden_records_pick_id_idx on public.golden_records (pick_id);
create index golden_records_reveal_at_idx on public.golden_records (reveal_at);
create index golden_records_chosen_at_idx on public.golden_records (chosen_at);

alter table public.golden_records enable row level security;

create policy "See your own, your people's on picks you can see, and every one on your own picks"
  on public.golden_records for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.picks
      where picks.id = golden_records.pick_id
        and (
          picks.user_id = (select auth.uid())
          or (
            picks.reveal_at <= now()
            and picks.user_id in (select private.my_people())
            and golden_records.user_id in (select private.my_people())
          )
        )
    )
  );

revoke all on table public.golden_records from anon, authenticated;
grant select (user_id, pick_id, reveal_at, chosen_at) on table public.golden_records to authenticated;
grant all on table public.golden_records to service_role;

create table public.golden_record_notifications (
  pick_id uuid not null references public.picks (id) on delete cascade,
  giver_id uuid not null references public.profiles (id) on delete cascade,
  claimed_at timestamptz not null default now(),
  primary key (pick_id, giver_id)
);

comment on table public.golden_record_notifications is
  'Golden records already announced to the pick''s owner, so each giver is announced once per pick. Secret key only.';

create index golden_record_notifications_giver_id_idx on public.golden_record_notifications (giver_id);

alter table public.golden_record_notifications enable row level security;
revoke all on table public.golden_record_notifications from anon, authenticated;
grant all on table public.golden_record_notifications to service_role;

-- --- Giving and taking back --------------------------------------------------------

-- Gives this week's golden record to a pick, or moves it there. Giving it to
-- the pick it's already on changes nothing. The primary key makes two calls at
-- once leave exactly one.
create function public.give_golden_record(p_pick_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  revealed timestamptz;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;

  select pick.reveal_at into revealed
    from public.picks as pick
    where pick.id = p_pick_id
      and pick.reveal_at <= now()
      and pick.user_id <> me
      and pick.user_id in (select private.my_people());
  if revealed is null then
    raise exception 'You can''t give that song your golden record.' using errcode = '42501';
  end if;
  if now() >= revealed + interval '7 days' then
    raise exception 'That week is over.' using errcode = '55000';
  end if;

  insert into public.golden_records as mine (user_id, reveal_at, pick_id)
    values (me, revealed, p_pick_id)
    on conflict (user_id, reveal_at) do update
      set pick_id = excluded.pick_id, chosen_at = excluded.chosen_at
      where mine.pick_id <> excluded.pick_id;
end;
$$;

comment on function public.give_golden_record(uuid) is
  'Gives the caller''s golden record for that week to a revealed pick they can see, not their own, or moves it there. Until 7 days after the reveal.';
revoke all on function public.give_golden_record(uuid) from public, anon;
grant execute on function public.give_golden_record(uuid) to authenticated;

-- Takes it back from a pick. Does nothing if it isn't there.
create function public.take_back_golden_record(p_pick_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  revealed timestamptz;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;

  select mine.reveal_at into revealed
    from public.golden_records as mine
    where mine.user_id = me and mine.pick_id = p_pick_id;
  if revealed is null then
    return;
  end if;
  if now() >= revealed + interval '7 days' then
    raise exception 'That week is over.' using errcode = '55000';
  end if;

  delete from public.golden_records as mine
    where mine.user_id = me and mine.pick_id = p_pick_id;
end;
$$;

comment on function public.take_back_golden_record(uuid) is
  'Takes the caller''s golden record back from a pick, until 7 days after its reveal. Does nothing if it isn''t there.';
revoke all on function public.take_back_golden_record(uuid) from public, anon;
grant execute on function public.take_back_golden_record(uuid) to authenticated;

-- --- Totals -------------------------------------------------------------------------

create function public.golden_record_counts(pick_ids uuid[])
returns table (pick_id uuid, golden_records integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if cardinality(golden_record_counts.pick_ids) > 200 then
    raise exception 'At most 200 picks at a time' using errcode = '22023';
  end if;

  return query
  select
    post.id,
    (select count(*)::integer from public.golden_records as given where given.pick_id = post.id)
  from public.picks as post
  where post.id = any (golden_record_counts.pick_ids)
    and post.reveal_at <= now()
    and post.user_id in (select private.my_people());
end;
$$;

comment on function public.golden_record_counts(uuid[]) is
  'For each revealed pick the caller can see (at most 200 IDs): everyone''s golden records on it. A number only, never who; never answers for an upcoming pick.';
revoke all on function public.golden_record_counts(uuid[]) from public, anon;
grant execute on function public.golden_record_counts(uuid[]) to authenticated;

-- --- Notifications --------------------------------------------------------------------

-- The choices to announce at p_now: made 15 minutes to 12 hours ago, never
-- announced before, by someone still connected to the pick's owner. They're
-- recorded as announced in the same step, so two checks at once never both get
-- one.
create function public.claim_golden_record_notifications(p_now timestamptz)
returns table (pick_id uuid, owner_id uuid, giver_id uuid, giver_name text)
language sql
volatile
security definer
set search_path = ''
as $$
  with claimed as (
    insert into public.golden_record_notifications as note (pick_id, giver_id)
      select given.pick_id, given.user_id
        from public.golden_records as given
        join public.picks as pick on pick.id = given.pick_id
        where given.chosen_at <= p_now - interval '15 minutes'
          and given.chosen_at > p_now - interval '12 hours'
          and (
            exists (
              select 1 from public.friendships
              where friendships.user_id = pick.user_id and friendships.friend_id = given.user_id
            )
            or exists (
              select 1
                from public.group_members as one
                join public.group_members as other on other.group_id = one.group_id
                where one.user_id = pick.user_id and other.user_id = given.user_id
            )
          )
      on conflict do nothing
      returning note.pick_id, note.giver_id
  )
  select claimed.pick_id, pick.user_id, claimed.giver_id, giver.display_name
    from claimed
    join public.picks as pick on pick.id = claimed.pick_id
    join public.profiles as giver on giver.id = claimed.giver_id;
$$;

comment on function public.claim_golden_record_notifications(timestamptz) is
  'Secret key only: the golden records to announce at p_now (chosen 15 minutes to 12 hours before), recording them as announced in the same step.';
revoke all on function public.claim_golden_record_notifications(timestamptz) from public, anon, authenticated;
grant execute on function public.claim_golden_record_notifications(timestamptz) to service_role;

-- Undoes a claim, pair by pair (the first pick with the first giver, and so
-- on), when sending couldn't start.
create function public.release_golden_record_notifications(p_pick_ids uuid[], p_giver_ids uuid[])
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.golden_record_notifications as note
    using unnest(p_pick_ids, p_giver_ids) as pair (pick_id, giver_id)
    where note.pick_id = pair.pick_id and note.giver_id = pair.giver_id;
$$;

comment on function public.release_golden_record_notifications(uuid[], uuid[]) is
  'Secret key only: forgets that these golden records were announced, pair by pair, so they can be claimed again.';
revoke all on function public.release_golden_record_notifications(uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.release_golden_record_notifications(uuid[], uuid[]) to service_role;

-- The switch. On by default: the default fills every existing row, and no row
-- at all still means every kind is on.
alter table public.notification_settings
  add column golden_record boolean not null default true;

-- Flips one of your switches, now with 'golden_record'. (Replaced, so it keeps
-- its grants: logged-in people only.)
create or replace function public.set_notification_setting(p_kind text, p_on boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if p_kind is null
    or p_kind not in ('reminder', 'reveal', 'friend_request', 'request_accepted', 'comment', 'golden_record', 'mix')
    or p_on is null then
    raise exception 'There''s no such notification switch.' using errcode = '22023';
  end if;

  insert into public.notification_settings (user_id) values (me) on conflict (user_id) do nothing;
  update public.notification_settings
  set reminder = case when p_kind = 'reminder' then p_on else reminder end,
      reveal = case when p_kind = 'reveal' then p_on else reveal end,
      friend_request = case when p_kind = 'friend_request' then p_on else friend_request end,
      request_accepted = case when p_kind = 'request_accepted' then p_on else request_accepted end,
      comment = case when p_kind = 'comment' then p_on else comment end,
      golden_record = case when p_kind = 'golden_record' then p_on else golden_record end,
      mix = case when p_kind = 'mix' then p_on else mix end
  where notification_settings.user_id = me;
end;
$$;

-- --- The admin centre's figures ---------------------------------------------------------

-- One row per reveal, oldest first, for the p_weeks reveals ending at p_latest
-- (7 days apart; Brisbane has no daylight saving):
--   gave      people who have a golden record on one of its songs;
--   eligible  those, and every account that existed at the reveal and is
--             connected (now) to someone else whose pick was in it.
create function public.admin_golden_record_weeks(p_latest timestamptz, p_weeks integer)
returns table (reveal_at timestamptz, eligible integer, gave integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_revealed_weeks(p_latest, p_weeks);

  return query
    with reveals as (
      select p_latest - back * interval '7 days' as at
        from generate_series(0, p_weeks - 1) as back
    ),
    connections as (
      select friendships.user_id as person, friendships.friend_id as other from public.friendships
      union
      select one.user_id, other.user_id
        from public.group_members as one
        join public.group_members as other on other.group_id = one.group_id and other.user_id <> one.user_id
    ),
    givers as (
      select given.reveal_at as at, given.user_id as person
        from public.golden_records as given
        join reveals on reveals.at = given.reveal_at
    ),
    able as (
      select reveals.at, connections.person
        from reveals
        join public.picks as pick on pick.reveal_at = reveals.at
        join connections on connections.other = pick.user_id
        join public.profiles as profile on profile.id = connections.person and profile.created_at <= reveals.at
      union
      select givers.at, givers.person from givers
    )
    select reveals.at,
           (select count(*) from able where able.at = reveals.at)::integer,
           (select count(*) from givers where givers.at = reveals.at)::integer
      from reveals
      order by reveals.at;
end;
$$;

comment on function public.admin_golden_record_weeks(timestamptz, integer) is
  'Admins only: for each of the p_weeks reveals up to p_latest (which must have happened), how many people gave a golden record and how many could have. Counts only.';
revoke all on function public.admin_golden_record_weeks(timestamptz, integer) from public, anon;
grant execute on function public.admin_golden_record_weeks(timestamptz, integer) to authenticated;

-- Golden records by the Brisbane day each was first given. Without p_from, from
-- the first one (at most 999 days back, so it fits the Data API's answers).
create function public.admin_daily_golden_records(p_from date, p_to date)
returns table (day date, golden_records integer)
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
    select greatest(coalesce(least(min(given.first_given_at at time zone 'Australia/Brisbane')::date, p_to), p_to), p_to - 999)
      into first_day
      from public.golden_records as given;
  end if;
  if p_to < first_day or p_to - first_day > 3660 then
    raise exception 'The range must run forwards, over at most 3660 days' using errcode = '22023';
  end if;

  return query
    with per_day as (
      select (given.first_given_at at time zone 'Australia/Brisbane')::date as day, count(*)::integer as n
        from public.golden_records as given
        where given.first_given_at >= (first_day::timestamp at time zone 'Australia/Brisbane')
          and given.first_given_at < ((p_to + 1)::timestamp at time zone 'Australia/Brisbane')
        group by 1
    )
    select dates.day::date, coalesce(per_day.n, 0)
      from generate_series(first_day, p_to, interval '1 day') as dates (day)
      left join per_day on per_day.day = dates.day::date
      order by dates.day;
end;
$$;

comment on function public.admin_daily_golden_records(date, date) is
  'Admins only: golden records per Brisbane day, by when each was first given. Counts only.';
revoke all on function public.admin_daily_golden_records(date, date) from public, anon;
grant execute on function public.admin_daily_golden_records(date, date) to authenticated;

-- This calendar month so far (to p_today) and the whole of last month.
create function public.admin_golden_record_months(p_today date)
returns table (this_month integer, last_month integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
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
    select (count(*) filter (where given.day >= month_start))::integer,
           (count(*) filter (where given.day < month_start))::integer
      from (
        select (golden_records.first_given_at at time zone 'Australia/Brisbane')::date as day
          from public.golden_records
      ) as given
      where given.day >= last_month_start and given.day <= p_today;
end;
$$;

comment on function public.admin_golden_record_months(date) is
  'Admins only: golden records this calendar month so far and in all of last month, by when each was first given. Counts only.';
revoke all on function public.admin_golden_record_months(date) from public, anon;
grant execute on function public.admin_golden_record_months(date) to authenticated;

-- The Users table: admin_users() as it was, with golden_given and
-- golden_received (all time) after the comments.

drop function public.admin_users(timestamptz);

create function public.admin_users(p_latest timestamptz default null)
returns table (
  user_id uuid,
  display_name text,
  sign_up_method text,
  created_at timestamptz,
  last_seen_at timestamptz,
  activity_score numeric,
  visits_7d integer,
  visits_30d integer,
  friends integer,
  groups integer,
  picks integer,
  likes integer,
  comments integer,
  golden_given integer,
  golden_received integer,
  playbacks integer,
  spotify_opens integer,
  mix_answers integer,
  mix_listens integer,
  eligible_reveals integer,
  eligible_picked integer,
  recent_reveals integer,
  recent_picked integer,
  streak integer,
  first_reveal_picked boolean,
  tracked_picks integer,
  tracked_opened integer,
  reveals_since_pick integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  today date := (now() at time zone 'Australia/Brisbane')::date;
  tracking_started timestamptz;
begin
  perform private.require_admin();
  if p_latest > now() then
    raise exception 'Retention is only worked out for reveals that have happened' using errcode = '22023';
  end if;
  select settings.reveal_tracking_started_at into tracking_started from public.app_settings as settings limit 1;

  return query
    with eligibility as (
      select person.id as person,
             person.created_at as joined_at,
             case
               when person.created_at <= p_latest
                 then floor(extract(epoch from (p_latest - person.created_at)) / extract(epoch from interval '7 days'))::integer + 1
               else 0
             end as reveals
        from public.profiles as person
        where p_latest is not null
    ),
    -- Each pick for a reveal its picker was eligible for, and how many
    -- reveals ago that was (0 is p_latest).
    eligible_picks as (
      select pick.user_id as person,
             pick.reveal_at as picked_for,
             (extract(epoch from (p_latest - pick.reveal_at)) / extract(epoch from interval '7 days'))::integer as weeks_ago
        from public.picks as pick
        join eligibility on eligibility.person = pick.user_id
        where pick.reveal_at between eligibility.joined_at and p_latest
          and extract(epoch from (p_latest - pick.reveal_at)) % extract(epoch from interval '7 days') = 0
    ),
    picked as (
      select eligible_picks.person,
             count(*)::integer as total,
             (count(*) filter (where eligible_picks.weeks_ago < 4))::integer as recent,
             min(eligible_picks.weeks_ago) as last_weeks_ago,
             max(eligible_picks.weeks_ago) as first_weeks_ago,
             (count(*) filter (where tracking.counts))::integer as tracked,
             (count(*) filter (where tracking.counts and seen.opened_at <= eligible_picks.picked_for + interval '24 hours'))::integer as opened
        from eligible_picks
        cross join lateral (
          select eligible_picks.picked_for >= tracking_started
                 and eligible_picks.picked_for + interval '24 hours' <= now() as counts
        ) as tracking
        left join public.reveal_opens as seen
          on seen.user_id = eligible_picks.person and seen.reveal_at = eligible_picks.picked_for
        group by eligible_picks.person
    ),
    streaks as (
      select counted.user_id as person, counted.streak as weeks
        from public.pick_streaks((select array_agg(eligibility.person) from eligibility), p_latest) as counted
    )
    select profiles.id,
           profiles.display_name,
           coalesce(users.raw_app_meta_data ->> 'provider', 'email'),
           profiles.created_at,
           activity.last_seen_at,
           profiles.activity_score::numeric,
           coalesce(activity.visits_7d, 0)::integer,
           coalesce(activity.visits_30d, 0)::integer,
           (select count(*) from public.friendships where friendships.user_id = profiles.id)::integer,
           (select count(*) from public.group_members where group_members.user_id = profiles.id)::integer,
           -- Revealed weeks only, so this never shows who's picked for the next one.
           (select count(*) from public.picks as pick
             where pick.user_id = profiles.id and pick.reveal_at <= now())::integer,
           (select count(*) from public.likes as liked where liked.user_id = profiles.id)::integer,
           (select count(*) from public.comments as written where written.user_id = profiles.id)::integer,
           (select count(*) from public.golden_records as given where given.user_id = profiles.id)::integer,
           (select count(*) from public.golden_records as received
             join public.picks as pick on pick.id = received.pick_id
             where pick.user_id = profiles.id)::integer,
           (select coalesce(sum(played.plays), 0) from public.playback_days as played
             where played.user_id = profiles.id)::integer,
           (select coalesce(sum(opened.opens), 0) from public.spotify_open_days as opened
             where opened.user_id = profiles.id)::integer,
           (select count(*) from public.mix_answers as answered where answered.user_id = profiles.id)::integer,
           (select count(*) from public.mix_listens as heard where heard.user_id = profiles.id)::integer,
           -- Without p_latest nobody has an eligibility row, so these are null.
           eligibility.reveals,
           case when eligibility.reveals is not null then coalesce(picked.total, 0) end,
           least(eligibility.reveals, case when eligibility.reveals is not null then 4 end),
           case when eligibility.reveals is not null then coalesce(picked.recent, 0) end,
           case when eligibility.reveals is not null then coalesce(streaks.weeks, 0) end,
           case when eligibility.reveals > 0 then coalesce(picked.first_weeks_ago = eligibility.reveals - 1, false) end,
           case when eligibility.reveals is not null then coalesce(picked.tracked, 0) end,
           case when eligibility.reveals is not null then coalesce(picked.opened, 0) end,
           picked.last_weeks_ago
      from public.profiles
      left join auth.users on users.id = profiles.id
      left join eligibility on eligibility.person = profiles.id
      left join picked on picked.person = profiles.id
      left join streaks on streaks.person = profiles.id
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

comment on function public.admin_users(timestamptz) is
  'Admins only: one row per account with sign-up method, dates, activity score, counts, and retention over the weekly reveals up to p_latest, which must have happened (null without it). Never email addresses or songs, or who has picked for the upcoming reveal.';

revoke all on function public.admin_users(timestamptz) from public, anon;
grant execute on function public.admin_users(timestamptz) to authenticated;

-- Let the Data API see the new version straight away.
notify pgrst, 'reload schema';
