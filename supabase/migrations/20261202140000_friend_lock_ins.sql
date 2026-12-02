-- Who's locked in, among friends: on People (a green ring around each friend
-- who's picked) and on Home ("3 of your friends have locked in their song of
-- the week!"), you see which of your friends have picked a song for the
-- upcoming reveal, but never which song. This widens the "locked in"
-- exception (group_lock_ins) from group-mates to friends too.
--
-- As with group_lock_ins, the picks table's rules don't change: nobody can
-- read anyone else's pick before its reveal. This function runs with the
-- database's own rights ("security definer") so it can look, and answers
-- only yes or no for each of the caller's own friends. It never returns
-- song details, and nothing at all about anyone else, or for a reveal that
-- has already happened.
--
--   reveal  the upcoming reveal (the app works it out from its schedule)

create function public.friend_lock_ins(reveal timestamptz)
returns table (user_id uuid, locked_in boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    friendships.friend_id,
    exists (
      select 1
      from public.picks
      where picks.user_id = friendships.friend_id
        and picks.reveal_at = friend_lock_ins.reveal
    ) as locked_in
  from public.friendships
  where friendships.user_id = (select auth.uid())
    and friend_lock_ins.reveal > now();
$$;

comment on function public.friend_lock_ins(timestamptz) is
  'For each of the caller''s friends: whether they have picked for the given upcoming reveal (yes or no only, never the song). Nothing about anyone else, or for a reveal that has passed.';

revoke execute on function public.friend_lock_ins(timestamptz) from public, anon;
grant execute on function public.friend_lock_ins(timestamptz) to authenticated;
