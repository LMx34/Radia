-- Counts on a profile's picks: each cover in a profile's grid shows how many
-- likes, listens and comments the pick has.
--
-- - post_counts(pick_ids): for each revealed pick the caller may see (at most
--   200 IDs), the total number of likes, comments and listeners (different
--   people other than the poster who played its preview, as in
--   post_listen_counts()). Numbers only, never who.
--
-- The totals are everyone's: they can include likes, comments and listens
-- from people the caller isn't connected to. Only the numbers leave the
-- database; who liked or commented still follows the likes and comments
-- tables' own rules. Nothing is said about a pick for the upcoming reveal,
-- and the picks table's own rules don't change.

create function public.post_counts(pick_ids uuid[])
returns table (pick_id uuid, likes integer, comments integer, listeners integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if cardinality(post_counts.pick_ids) > 200 then
    raise exception 'At most 200 picks at a time' using errcode = '22023';
  end if;

  return query
  select
    post.id,
    (select count(*)::integer from public.likes as liked where liked.pick_id = post.id),
    (select count(*)::integer from public.comments as comment where comment.pick_id = post.id),
    (
      select count(*)::integer
      from public.post_listens as listen
      where listen.pick_id = post.id
        and listen.user_id <> post.user_id
    )
  from public.picks as post
  where post.id = any (post_counts.pick_ids)
    and post.reveal_at <= now()
    and post.user_id in (select private.my_people());
end;
$$;

comment on function public.post_counts(uuid[]) is
  'For each revealed pick the caller can see (at most 200 IDs): total likes, comments and listeners (not the poster). Numbers only, never who; never answers for an upcoming pick.';

revoke all on function public.post_counts(uuid[]) from public, anon;
grant execute on function public.post_counts(uuid[]) to authenticated;
