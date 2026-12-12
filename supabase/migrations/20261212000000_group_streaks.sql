-- Group streaks: how many revealed weeks in a row every member of a group
-- picked a song, counting back from the latest reveal. A week counts only
-- the people who were members at its reveal (they'd joined by then), so a
-- new member never breaks earlier weeks, and people who've left don't count
-- at all. A reveal at which nobody was a member yet ends the streak.
--
-- Like pick_streaks, it only changes at a reveal: a reveal still to come
-- (after now) never counts, so it can't give away whether everyone has
-- picked yet.
--
-- Only the group's own members get a number. Everyone else gets 0, which
-- says nothing, not even whether the group exists. It's "security definer"
-- so it can see every member's picks and join times, and gives out only
-- the one number: never songs, or who did or didn't pick.
--
--   p_group  the group
--   latest   the latest reveal (the app works it out from its schedule)
--   step     the time between reveals: a week (the app's test mode uses minutes)

create function public.group_streak(p_group uuid, latest timestamptz, step interval default interval '7 days')
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  streak integer := 0;
  reveal timestamptz := latest;
  half interval := step / 2;
begin
  if p_group is null or latest is null or step is null or step <= interval '0' then
    return 0;
  end if;
  if not exists (
    select 1 from public.group_members
    where group_members.group_id = p_group and group_members.user_id = auth.uid()
  ) then
    return 0;
  end if;

  -- At most 1000 reveals back: far more than any real streak, and it keeps a
  -- tiny step from looping for long.
  while streak < 1000 and reveal <= now() loop
    -- Nobody was a member yet: the streak ends here.
    exit when not exists (
      select 1 from public.group_members
      where group_members.group_id = p_group and group_members.joined_at <= reveal
    );
    -- Someone who was a member at this reveal has no pick for it.
    exit when exists (
      select 1 from public.group_members
      where group_members.group_id = p_group
        and group_members.joined_at <= reveal
        and not exists (
          select 1 from public.picks
          where picks.user_id = group_members.user_id
            -- The pick for this reveal (within half a step, like pick_streaks' rounding).
            and picks.reveal_at > reveal - half
            and picks.reveal_at <= reveal + half
            and picks.reveal_at <= now()
        )
    );
    streak := streak + 1;
    reveal := reveal - step;
  end loop;

  return streak;
end;
$$;

comment on function public.group_streak(uuid, timestamptz, interval) is
  'How many revealed weeks in a row every member of a group picked, back from the latest reveal, counting only those who were members at each reveal. 0 for anyone who isn''t a member.';

revoke execute on function public.group_streak(uuid, timestamptz, interval) from public, anon;
grant execute on function public.group_streak(uuid, timestamptz, interval) to authenticated;
