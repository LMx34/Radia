-- Song pick counts: under each post's artist, a small line says how many
-- people on Radia picked the same song that week ("3 picked this week") and
-- how many picked it in earlier weeks ("5 people before"), or that it's the
-- first ever pick of that song.
--
-- The counts take in everyone on Radia, not only the caller's connections,
-- so this function runs with the database's own rights ("security definer").
-- It gives out numbers only, never who picked, and:
--   - answers only for picks the caller may already see under the picks
--     rules, and only once they're revealed (their own, or their people's);
--     any other ID gets no row;
--   - counts only revealed picks: every pick it counts is for the post's own
--     week or an earlier one, and the post's week has passed, so it can never
--     show whether anyone has picked a song for the upcoming reveal;
--   - takes at most 200 IDs at a time.
-- The picks table's own rules don't change.
--
--   pick_ids  the posts on the page (the Feed's week, or one post)
--
-- Returns, for each of them the caller may see:
--   this_week  different people who picked the same Spotify track for the
--              same reveal (the poster included)
--   before     different people who picked it for any earlier reveal

create function public.song_pick_counts(pick_ids uuid[])
returns table (pick_id uuid, this_week integer, before integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if cardinality(song_pick_counts.pick_ids) > 200 then
    raise exception 'At most 200 picks at a time' using errcode = '22023';
  end if;

  return query
  select
    post.id,
    (
      select count(distinct same.user_id)::integer
      from public.picks as same
      where same.spotify_track_id = post.spotify_track_id
        and same.reveal_at = post.reveal_at
    ),
    (
      select count(distinct earlier.user_id)::integer
      from public.picks as earlier
      where earlier.spotify_track_id = post.spotify_track_id
        and earlier.reveal_at < post.reveal_at
    )
  from public.picks as post
  where post.id = any (song_pick_counts.pick_ids)
    and post.reveal_at <= now()
    and post.user_id in (select private.my_people());
end;
$$;

comment on function public.song_pick_counts(uuid[]) is
  'For each revealed pick the caller can see (at most 200 IDs): how many different people on Radia picked the same Spotify track that week, and in earlier weeks. Numbers only, never who; never counts an upcoming pick.';

revoke execute on function public.song_pick_counts(uuid[]) from public, anon;
grant execute on function public.song_pick_counts(uuid[]) to authenticated;

-- Counting picks of one track by week.
create index picks_spotify_track_id_reveal_at_idx
  on public.picks (spotify_track_id, reveal_at);
