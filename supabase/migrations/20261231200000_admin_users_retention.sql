-- Retention per person, for the admin centre's Users table: admin_users()
-- now takes the latest reveal (p_latest) and adds nine columns about the
-- reveals each person was eligible for. Those are p_latest and the reveals
-- exactly 7 days apart before it (Brisbane has no daylight saving), at or
-- after their account was created, as in admin_retention_weeks():
--   eligible_reveals     how many there were (0 if none yet);
--   eligible_picked      those they picked for;
--   recent_reveals       those among the latest 4;
--   recent_picked        those of the latest 4 they picked for;
--   streak               as pick_streaks() counts it;
--   first_reveal_picked  whether they picked for the first, or null with none;
--   tracked_picks        their picks since open tracking began, for reveals at
--                        least 24 hours old;
--   tracked_opened       those opened within 24 hours of the reveal;
--   reveals_since_pick   how many reveals ago they last picked (0 is
--                        p_latest), or null if they never have.
--
-- It refuses a reveal still to come, so it never shows who's locked in.
-- Without p_latest (how the live app calls it until the new code is out) the
-- existing columns are as before, and the new ones are null.

drop function public.admin_users();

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
