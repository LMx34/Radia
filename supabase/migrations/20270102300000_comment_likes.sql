-- Radia: liking comments (Lewis, 2 January 2027), on posts and in the Midweek
-- Mix, replies and GIF comments included.
--
-- - comment_likes and mix_comment_likes: one row per person per comment. You
--   can like any comment you can see, your own included.
-- - Who liked a comment is never shown, so nobody can read anyone else's rows.
--   comment_like_counts() and mix_comment_like_counts() give the numbers:
--   everyone's likes, the same for everyone who can see the comment, whether
--   you like it, and whether the post's owner does ("by author").
--
-- user_id points at auth.users, not profiles: a table joining comments to
-- profiles would give Supabase a second way from a comment to a profile, and
-- it then refuses to load a comment's author unless told which to use.

-- ===========================================================================
-- Likes on comments on picks
-- ===========================================================================

create table public.comment_likes (
  comment_id uuid not null references public.comments (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

comment on table public.comment_likes is
  'Likes on comments on picks, replies included: one per person per comment. You read only your own; comment_like_counts() gives the numbers.';

create index comment_likes_user_id_idx on public.comment_likes (user_id);

alter table public.comment_likes enable row level security;

create policy "See your own likes on comments"
  on public.comment_likes for select
  to authenticated
  using (user_id = (select auth.uid()));

-- The comments' own rules decide which comments you can see.
create policy "Like comments you can see, as yourself"
  on public.comment_likes for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.comments where comments.id = comment_likes.comment_id)
  );

create policy "Unlike: remove your own likes on comments"
  on public.comment_likes for delete
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.comment_likes from anon, authenticated;
grant select, delete on table public.comment_likes to authenticated;
grant insert (comment_id, user_id) on table public.comment_likes to authenticated;
grant all on table public.comment_likes to service_role;

-- One comment's numbers. It doesn't check that the caller can see the
-- comment: comment_like_counts(), the only thing that calls it, does.
create function private.comment_like_totals(p_comment_id uuid)
returns table (likes integer, liked_by_you boolean, liked_by_author boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    count(*)::integer,
    coalesce(bool_or(hearts.user_id = (select auth.uid())), false),
    coalesce(bool_or(hearts.user_id = owned.user_id and said.user_id <> owned.user_id), false)
  from public.comment_likes as hearts
  join public.comments as said on said.id = hearts.comment_id
  join public.picks as owned on owned.id = said.pick_id
  where hearts.comment_id = p_comment_id
$$;

-- Runs as the caller, so the comments' own rules decide which are counted.
create function public.comment_like_counts(comment_ids uuid[])
returns table (comment_id uuid, likes integer, liked_by_you boolean, liked_by_author boolean)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if cardinality(comment_ids) > 200 then
    raise exception 'At most 200 comments at a time' using errcode = '22023';
  end if;
  return query
    select said.id, totals.likes, totals.liked_by_you, totals.liked_by_author
    from public.comments as said
    cross join lateral private.comment_like_totals(said.id) as totals
    where said.id = any (comment_ids)
      and totals.likes > 0;
end;
$$;

comment on function public.comment_like_counts(uuid[]) is
  'How many people like each of these comments on picks, whether the caller does, and whether the pick''s owner does (never for their own comment). Only comments the caller can see that have likes, at most 200. Never who.';

revoke all on function private.comment_like_totals(uuid) from public, anon;
grant execute on function private.comment_like_totals(uuid) to authenticated;
revoke all on function public.comment_like_counts(uuid[]) from public, anon;
grant execute on function public.comment_like_counts(uuid[]) to authenticated;

-- ===========================================================================
-- Likes on comments on Midweek Mix answers
-- ===========================================================================

create table public.mix_comment_likes (
  comment_id uuid not null references public.mix_comments (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

comment on table public.mix_comment_likes is
  'Likes on comments on Midweek Mix answers, replies included: one per person per comment. You read only your own; mix_comment_like_counts() gives the numbers.';

create index mix_comment_likes_user_id_idx on public.mix_comment_likes (user_id);

alter table public.mix_comment_likes enable row level security;

create policy "See your own likes on comments"
  on public.mix_comment_likes for select
  to authenticated
  using (user_id = (select auth.uid()));

-- The comments' own rules decide which comments you can see.
create policy "Like comments you can see, as yourself"
  on public.mix_comment_likes for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.mix_comments where mix_comments.id = mix_comment_likes.comment_id)
  );

create policy "Unlike: remove your own likes on comments"
  on public.mix_comment_likes for delete
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.mix_comment_likes from anon, authenticated;
grant select, delete on table public.mix_comment_likes to authenticated;
grant insert (comment_id, user_id) on table public.mix_comment_likes to authenticated;
grant all on table public.mix_comment_likes to service_role;

-- One comment's numbers. It doesn't check that the caller can see the
-- comment: mix_comment_like_counts(), the only thing that calls it, does.
create function private.mix_comment_like_totals(p_comment_id uuid)
returns table (likes integer, liked_by_you boolean, liked_by_author boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    count(*)::integer,
    coalesce(bool_or(hearts.user_id = (select auth.uid())), false),
    coalesce(bool_or(hearts.user_id = owned.user_id and said.user_id <> owned.user_id), false)
  from public.mix_comment_likes as hearts
  join public.mix_comments as said on said.id = hearts.comment_id
  join public.mix_answers as owned on owned.id = said.answer_id
  where hearts.comment_id = p_comment_id
$$;

-- Runs as the caller, so the comments' own rules decide which are counted.
create function public.mix_comment_like_counts(comment_ids uuid[])
returns table (comment_id uuid, likes integer, liked_by_you boolean, liked_by_author boolean)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if cardinality(comment_ids) > 200 then
    raise exception 'At most 200 comments at a time' using errcode = '22023';
  end if;
  return query
    select said.id, totals.likes, totals.liked_by_you, totals.liked_by_author
    from public.mix_comments as said
    cross join lateral private.mix_comment_like_totals(said.id) as totals
    where said.id = any (comment_ids)
      and totals.likes > 0;
end;
$$;

comment on function public.mix_comment_like_counts(uuid[]) is
  'How many people like each of these comments on Midweek Mix answers, whether the caller does, and whether the answer''s owner does (never for their own comment). Only comments the caller can see that have likes, at most 200. Never who.';

revoke all on function private.mix_comment_like_totals(uuid) from public, anon;
grant execute on function private.mix_comment_like_totals(uuid) to authenticated;
revoke all on function public.mix_comment_like_counts(uuid[]) from public, anon;
grant execute on function public.mix_comment_like_counts(uuid[]) to authenticated;

notify pgrst, 'reload schema';
