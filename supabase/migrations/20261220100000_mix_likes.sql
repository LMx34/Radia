-- Radia: likes on Midweek Mix answers (Lewis, 20 December 2026).
--
-- The same rules as likes on posts:
-- - You can like an answer you can read (the rules on mix_answers decide:
--   your people's, once you've answered or the prompt has closed), once,
--   and never your own.
-- - On an answer you can read, you see likes from your people (and your
--   own). The person whose answer it is sees every like on it, connected or
--   not.
-- - You can take away only your own like, and nobody can change one.
--
-- People like and unlike directly (insert and delete their own row); the
-- rules below check everything. Likes aren't notified to anyone.

create table public.mix_likes (
  answer_id uuid not null references public.mix_answers (id) on delete cascade,
  user_id uuid not null default auth.uid()
    references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- One like per person per answer.
  primary key (answer_id, user_id)
);

comment on table public.mix_likes is
  'Likes on Midweek Mix answers: one per person per answer, never on your own. Readable if you can read the answer and are connected to the liker, or it''s your answer.';

-- Used when someone's account (and so their likes) is deleted.
create index mix_likes_user_id_idx on public.mix_likes (user_id);

alter table public.mix_likes enable row level security;

-- The rules below look the answer up with the signed-in person's own rights,
-- so "the answer exists" means "they can read it".
create policy "See your people's likes on answers you can see, and every like on your own"
  on public.mix_likes for select
  to authenticated
  using (
    exists (
      select 1 from public.mix_answers
      where mix_answers.id = mix_likes.answer_id
        and (
          mix_answers.user_id = (select auth.uid())
          or mix_likes.user_id = (select auth.uid())
          or mix_likes.user_id in (select private.my_people())
        )
    )
  );

create policy "Like answers you can see, as yourself, except your own"
  on public.mix_likes for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.mix_answers
      where mix_answers.id = mix_likes.answer_id
        and mix_answers.user_id <> (select auth.uid())
    )
  );

create policy "Unlike: remove your own likes"
  on public.mix_likes for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- Logged-out visitors get nothing. Signed-in people can read, like (naming
-- only the answer and themselves, never the time) and unlike, but never
-- change a like.
revoke all on table public.mix_likes from anon, authenticated;
grant select, delete on table public.mix_likes to authenticated;
grant insert (answer_id, user_id) on table public.mix_likes to authenticated;
grant all on table public.mix_likes to service_role;
