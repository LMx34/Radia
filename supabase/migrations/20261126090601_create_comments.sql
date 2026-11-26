-- Radia, Stage 2: comments on posts.
--
-- People can comment on a pick once it has been revealed (never before), and
-- everyone signed in can read the comments on revealed picks. You can delete
-- your own comments, and the person whose pick it is can remove comments on
-- it. Comments can't be edited.
--
-- Each rule checks the pick with the commenter's own rights, so it only ever
-- sees picks that person is allowed to see.


create table public.comments (
  id uuid primary key default gen_random_uuid(),
  pick_id uuid not null references public.picks (id) on delete cascade,
  user_id uuid not null default auth.uid()
    references public.profiles (id) on delete cascade,
  body text not null
    constraint comments_body_length
    check (char_length(body) <= 500 and body ~ '\S'),
  created_at timestamptz not null default now()
);

comment on table public.comments is
  'Comments on revealed picks. Readable by everyone signed in once the pick is revealed.';

-- A post's comments are shown oldest first.
create index comments_pick_id_created_at_idx on public.comments (pick_id, created_at);
-- Used when someone's account (and so their comments) is deleted.
create index comments_user_id_idx on public.comments (user_id);

alter table public.comments enable row level security;

create policy "See comments on revealed picks"
  on public.comments for select
  to authenticated
  using (
    exists (
      select 1 from public.picks
      where picks.id = comments.pick_id and picks.reveal_at <= now()
    )
  );

create policy "Comment on revealed picks, as yourself"
  on public.comments for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.picks
      where picks.id = comments.pick_id and picks.reveal_at <= now()
    )
  );

create policy "Delete your own comments, or any on your own pick"
  on public.comments for delete
  to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.picks
      where picks.id = comments.pick_id and picks.user_id = (select auth.uid())
    )
  );

-- Logged-out visitors get nothing. Signed-in people go through the rules above.
revoke all on table public.comments from anon, authenticated;
grant select, insert, delete on table public.comments to authenticated;
grant all on table public.comments to service_role;


-- Let the Data API see the new table straight away.
notify pgrst, 'reload schema';
