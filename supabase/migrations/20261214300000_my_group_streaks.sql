-- All your groups' streaks at once, for the group tags on the Feed and
-- profiles and the list of your groups on People: one row for each group
-- you're in, with the same number group_streak gives you for it (weeks in a
-- row every member at that reveal picked; a reveal still to come never
-- counts).
--
-- It runs with the caller's own rights ("security invoker") and only looks
-- at the caller's own memberships, so it never returns anything about a
-- group they aren't in. group_streak checks membership again for each one.
--
--   latest  the latest reveal (the app works it out from its schedule)
--   step    the time between reveals: a week (the app's test mode uses minutes)

create function public.my_group_streaks(latest timestamptz, step interval default interval '7 days')
returns table (group_id uuid, streak integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select group_members.group_id, public.group_streak(group_members.group_id, latest, step)
  from public.group_members
  where group_members.user_id = (select auth.uid());
$$;

comment on function public.my_group_streaks(timestamptz, interval) is
  'Every group streak of the caller''s own groups, one row per group, counted as group_streak counts it. Nothing about groups the caller isn''t in.';

revoke execute on function public.my_group_streaks(timestamptz, interval) from public, anon;
grant execute on function public.my_group_streaks(timestamptz, interval) to authenticated;
