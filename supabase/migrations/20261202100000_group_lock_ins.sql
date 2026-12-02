-- Who's locked in: on a group's page (and on Home), members see which of
-- their group-mates have picked a song for the upcoming reveal, but never
-- which song. This is a deliberate exception to "nothing about a pick shows
-- before its reveal", and it only applies inside groups.
--
-- The picks table's rules don't change: nobody can read anyone else's pick
-- before its reveal. Instead, this function runs with the database's own
-- rights ("security definer") so it can look, and answers only yes or no
-- for each member of the groups the caller is in. It never returns any song
-- details, and nothing at all for a group the caller isn't in, or for a
-- reveal that has already happened.
--
--   reveal      the upcoming reveal (the app works it out from its schedule)
--   only_group  one group (its page), or null for all the caller's groups (Home)
--
-- Changing your song keeps you locked in, and removing your pick undoes it.
-- Each reveal starts afresh, because nobody has a pick for the next one yet.

create function public.group_lock_ins(reveal timestamptz, only_group uuid default null)
returns table (group_id uuid, user_id uuid, locked_in boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    members.group_id,
    members.user_id,
    exists (
      select 1
      from public.picks
      where picks.user_id = members.user_id
        and picks.reveal_at = group_lock_ins.reveal
    ) as locked_in
  from public.group_members as members
  where members.group_id in (
      select mine.group_id
      from public.group_members as mine
      where mine.user_id = (select auth.uid())
    )
    and (group_lock_ins.only_group is null or members.group_id = group_lock_ins.only_group)
    and group_lock_ins.reveal > now();
$$;

comment on function public.group_lock_ins(timestamptz, uuid) is
  'For each member of the caller''s groups: whether they have picked for the given upcoming reveal (yes or no only, never the song). Nothing for other groups, or for a reveal that has passed.';

revoke execute on function public.group_lock_ins(timestamptz, uuid) from public, anon;
grant execute on function public.group_lock_ins(timestamptz, uuid) to authenticated;
