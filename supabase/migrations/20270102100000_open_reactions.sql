-- Radia: everyone who can see a post sees everything on it (Lewis, 2 January
-- 2027).
--
-- Until now you saw a like, a comment or a golden record only if you were
-- connected to whoever made it, so the numbers differed from person to
-- person. Now, if you can see a pick (revealed, by one of your people) or a
-- Midweek Mix answer, you see every like, comment, reply and golden record on
-- it, including those made before this change. Who can see picks and answers
-- hasn't changed.
--
-- Someone you aren't connected to still has a private profile: its row stays
-- unreadable. What's shown of them comes from these functions:
-- - people_cards(): name, photo and your link to them, which searching by
--   name already gives.
-- - mutual_friends(): the friends you have in common, so only your friends.
-- - can_see_posts_of(): secret key only. Whether someone can still see what's
--   posted by someone else, asked before telling them about a reply there.

-- ===========================================================================
-- Likes
-- ===========================================================================

drop policy "See your people's likes on picks you can see, and every like on your own" on public.likes;
create policy "See every like on picks you can see"
  on public.likes for select
  to authenticated
  using (
    exists (
      select 1 from public.picks
      where picks.id = likes.pick_id
        and (
          picks.user_id = (select auth.uid())
          or (picks.reveal_at <= now() and picks.user_id in (select private.my_people()))
        )
    )
  );

-- The answers' own rules decide which answers you can see.
drop policy "See your people's likes on answers you can see, and every like on your own" on public.mix_likes;
create policy "See every like on answers you can see"
  on public.mix_likes for select
  to authenticated
  using (exists (select 1 from public.mix_answers where mix_answers.id = mix_likes.answer_id));

-- ===========================================================================
-- Comments and replies
-- ===========================================================================

-- Whether `parent` is an original comment on `pick`. The rules that call
-- these two check that you can see the pick (or answer) itself.
create or replace function private.can_see_comment_thread(parent uuid, pick uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.comments
    where comments.id = parent
      and comments.pick_id = pick
      and comments.parent_id is null
  )
$$;

create or replace function private.can_see_mix_comment_thread(parent uuid, answer uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.mix_comments
    where mix_comments.id = parent
      and mix_comments.answer_id = answer
      and mix_comments.parent_id is null
  )
$$;

drop policy "See your people's comments on picks you can see" on public.comments;
create policy "See every comment on picks you can see"
  on public.comments for select
  to authenticated
  using (
    exists (
      select 1 from public.picks
      where picks.id = comments.pick_id
        and picks.reveal_at <= now()
        and picks.user_id in (select private.my_people())
    )
  );

drop policy "See your people's comments on answers you can see" on public.mix_comments;
create policy "See every comment on answers you can see"
  on public.mix_comments for select
  to authenticated
  using (exists (select 1 from public.mix_answers where mix_answers.id = mix_comments.answer_id));

-- ===========================================================================
-- Golden records
-- ===========================================================================

drop policy "See your own, your people's on picks you can see, and every one on your own picks" on public.golden_records;
create policy "See your own, and every one on picks you can see"
  on public.golden_records for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.picks
      where picks.id = golden_records.pick_id
        and (
          picks.user_id = (select auth.uid())
          or (picks.reveal_at <= now() and picks.user_id in (select private.my_people()))
        )
    )
  );

-- ===========================================================================
-- People you aren't connected to
-- ===========================================================================

create function public.people_cards(person_ids uuid[])
returns table (person_id uuid, person_name text, person_photo text, relation text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if cardinality(person_ids) > 200 then
    raise exception 'At most 200 people at a time' using errcode = '22023';
  end if;
  return query
    select profiles.id, profiles.display_name, profiles.avatar_url, private.relation(me, profiles.id)
    from public.profiles
    where profiles.id = any (person_ids)
      and profiles.name_confirmed;
end;
$$;

comment on function public.people_cards(uuid[]) is
  'Name, current photo and the caller''s link (friend, received, sent or none) for these confirmed accounts, at most 200. Nothing else about them.';

create function public.mutual_friends(p_person_id uuid)
returns table (person_id uuid, person_name text, person_photo text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if p_person_id = me
    or not exists (select 1 from public.profiles where profiles.id = p_person_id and profiles.name_confirmed)
  then
    return;
  end if;
  return query
    select profiles.id, profiles.display_name, profiles.avatar_url
    from public.friendships as mine
    join public.friendships as theirs on theirs.friend_id = mine.friend_id and theirs.user_id = p_person_id
    join public.profiles on profiles.id = mine.friend_id
    where mine.user_id = me
      and profiles.name_confirmed
    order by lower(profiles.display_name), profiles.id;
end;
$$;

comment on function public.mutual_friends(uuid) is
  'The caller''s own friends who are also friends with this person: ID, name and photo, by name.';

create function public.can_see_posts_of(p_viewer uuid, p_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_viewer = p_owner, false)
    or exists (
      select 1 from public.friendships
      where friendships.user_id = p_viewer and friendships.friend_id = p_owner
    )
    or exists (
      select 1
      from public.group_members as mine
      join public.group_members as theirs on theirs.group_id = mine.group_id
      where mine.user_id = p_viewer and theirs.user_id = p_owner
    )
$$;

comment on function public.can_see_posts_of(uuid, uuid) is
  'Whether p_viewer is p_owner, their friend, or in a group with them. Secret key only: asked before notifying someone about a reply.';

revoke all on function public.people_cards(uuid[]) from public, anon;
revoke all on function public.mutual_friends(uuid) from public, anon;
revoke all on function public.can_see_posts_of(uuid, uuid) from public, anon, authenticated;
grant execute on function public.people_cards(uuid[]) to authenticated;
grant execute on function public.mutual_friends(uuid) to authenticated;
grant execute on function public.can_see_posts_of(uuid, uuid) to service_role;

comment on table public.mix_comments is
  'Comments on Midweek Mix answers. Readable if you can read the answer.';
comment on table public.mix_likes is
  'Likes on Midweek Mix answers: one per person per answer, never on your own. Readable if you can read the answer.';
comment on table public.comments is
  'Comments on revealed picks. Readable by everyone who can see the pick.';

notify pgrst, 'reload schema';
