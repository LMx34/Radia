-- Streaks: how many revealed weeks in a row someone has picked a song,
-- counting back from the latest reveal. It only changes at a reveal: up by
-- one if they had a pick for it, back to 0 if they didn't. A pick for the
-- upcoming reveal never counts, so a streak can't give away whether
-- someone has picked yet.
--
-- It runs with the caller's own rights ("security invoker"), so it only
-- counts picks the caller is allowed to see: their own, and the revealed
-- picks of people they're connected to. Anyone else comes back with no
-- streak at all.
--
--   people  whose streaks (for example, everyone on the Feed)
--   latest  the latest reveal (the app works it out from its schedule)
--   step    the time between reveals: a week (the app's test mode uses minutes)

create function public.pick_streaks(people uuid[], latest timestamptz, step interval default interval '7 days')
returns table (user_id uuid, streak integer)
language sql
stable
security invoker
set search_path = ''
as $$
  with weeks as (
    select
      picks.user_id,
      -- 0 for the latest reveal, 1 for the one before, and so on.
      round(extract(epoch from (latest - picks.reveal_at)) / extract(epoch from step))::integer as weeks_ago
    from public.picks
    where picks.user_id = any (people)
      and picks.reveal_at <= least(latest, now())
  ),
  numbered as (
    select
      weeks.user_id,
      weeks.weeks_ago,
      row_number() over (partition by weeks.user_id order by weeks.weeks_ago) - 1 as place
    from weeks
    where weeks.weeks_ago >= 0
  )
  -- Weeks in an unbroken run from the latest reveal: after the first gap,
  -- each week's "weeks ago" is ahead of its place in the list, so it stops counting.
  select numbered.user_id, (count(*) filter (where numbered.weeks_ago = numbered.place))::integer as streak
  from numbered
  group by numbered.user_id;
$$;

comment on function public.pick_streaks(uuid[], timestamptz, interval) is
  'How many revealed weeks in a row each person has picked, back from the latest reveal. Only counts picks the caller can see, and never one for a reveal still to come.';

revoke execute on function public.pick_streaks(uuid[], timestamptz, interval) from public, anon;
grant execute on function public.pick_streaks(uuid[], timestamptz, interval) to authenticated;
