-- Radia: replies to comments, on picks and on Midweek Mix answers
-- (Lewis, 20 December 2026).
--
-- A reply is a comment with a parent_id: the original comment it answers.
-- - Replies are one level deep: a parent is always an original comment
--   (the app files a reply to a reply under the thread's original comment).
-- - A reply is on the same pick (or answer) as its parent.
-- - You can reply only to a comment you can see, as yourself.
-- - You see a reply only if you could see it as a comment AND you can see
--   the comment it answers, so a thread never dangles from a comment that's
--   hidden from you.
-- - Deleting a comment (picks only; Midweek Mix comments can't be deleted)
--   deletes its replies. The same goes for a comment deleted along with its
--   writer's account.
--
-- The rules on a table can't read that same table (Postgres would go round
-- in circles), so the parent is looked up by the two functions below, which
-- run with the database's own rights but only ever answer for the signed-in
-- person: is this an original comment on that pick (or answer), by someone
-- they're connected to (or by themselves)?

alter table public.comments
  add column parent_id uuid references public.comments (id) on delete cascade;
comment on column public.comments.parent_id is
  'The original comment this one replies to (null for an original comment). Always an original comment on the same pick.';
create index comments_parent_id_idx on public.comments (parent_id);

alter table public.mix_comments
  add column parent_id uuid references public.mix_comments (id) on delete cascade;
comment on column public.mix_comments.parent_id is
  'The original comment this one replies to (null for an original comment). Always an original comment on the same answer.';
create index mix_comments_parent_id_idx on public.mix_comments (parent_id);

-- Whether the signed-in person can see `parent` as an original comment on
-- `pick`. (The pick itself is checked by the rule that calls this.)
create function private.can_see_comment_thread(parent uuid, pick uuid)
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
      and comments.user_id in (select private.my_people())
  )
$$;

-- The same for a Midweek Mix comment on `answer`.
create function private.can_see_mix_comment_thread(parent uuid, answer uuid)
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
      and mix_comments.user_id in (select private.my_people())
  )
$$;

revoke all on function private.can_see_comment_thread(uuid, uuid) from public;
revoke all on function private.can_see_mix_comment_thread(uuid, uuid) from public;
-- The privacy rules run as the signed-in person, so they need these two.
grant execute on function private.can_see_comment_thread(uuid, uuid) to authenticated;
grant execute on function private.can_see_mix_comment_thread(uuid, uuid) to authenticated;

-- --- Comments on picks -------------------------------------------------------

drop policy "See your people's comments on picks you can see" on public.comments;
create policy "See your people's comments on picks you can see"
  on public.comments for select
  to authenticated
  using (
    user_id in (select private.my_people())
    and exists (
      select 1 from public.picks
      where picks.id = comments.pick_id
        and picks.reveal_at <= now()
        and picks.user_id in (select private.my_people())
    )
    and (parent_id is null or private.can_see_comment_thread(parent_id, pick_id))
  );

drop policy "Comment as yourself, on revealed picks you can see" on public.comments;
create policy "Comment as yourself, on revealed picks you can see"
  on public.comments for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.picks
      where picks.id = comments.pick_id
        and picks.reveal_at <= now()
        and picks.user_id in (select private.my_people())
    )
    and (parent_id is null or private.can_see_comment_thread(parent_id, pick_id))
  );

-- (comments' insert grant already covers every column, parent_id included.)

-- --- Comments on Midweek Mix answers ------------------------------------------

drop policy "See your people's comments on answers you can see" on public.mix_comments;
create policy "See your people's comments on answers you can see"
  on public.mix_comments for select
  to authenticated
  using (
    user_id in (select private.my_people())
    and exists (select 1 from public.mix_answers where mix_answers.id = mix_comments.answer_id)
    and (parent_id is null or private.can_see_mix_comment_thread(parent_id, answer_id))
  );

drop policy "Comment as yourself, on answers you can see" on public.mix_comments;
create policy "Comment as yourself, on answers you can see"
  on public.mix_comments for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.mix_answers where mix_answers.id = mix_comments.answer_id)
    and (parent_id is null or private.can_see_mix_comment_thread(parent_id, answer_id))
  );

grant insert (parent_id) on table public.mix_comments to authenticated;
