-- Radia: likes on posts.
--
-- Anyone who can see a revealed pick can like it, once, except the person
-- whose pick it is. Who sees a like follows the comments rule: on a pick you
-- can see, you only see likes from people you're connected to (and your
-- own). The person whose pick it is sees every like on it.
--
-- People like and unlike directly (insert and delete their own row); the
-- rules below check everything.

create table public.likes (
  pick_id uuid not null references public.picks (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- One like per person per pick.
  primary key (pick_id, user_id)
);

comment on table public.likes is 'Likes on picks: one per person per pick.';

-- Used when someone's account (and so their likes) is deleted.
create index likes_user_id_idx on public.likes (user_id);

alter table public.likes enable row level security;

create policy "See your people's likes on picks you can see, and every like on your own"
  on public.likes for select
  to authenticated
  using (
    exists (
      select 1 from public.picks
      where picks.id = likes.pick_id
        and (
          picks.user_id = (select auth.uid())
          or (
            picks.reveal_at <= now()
            and picks.user_id in (select private.my_people())
            and likes.user_id in (select private.my_people())
          )
        )
    )
  );

create policy "Like revealed picks you can see, as yourself, except your own"
  on public.likes for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.picks
      where picks.id = likes.pick_id
        and picks.reveal_at <= now()
        and picks.user_id <> (select auth.uid())
        and picks.user_id in (select private.my_people())
    )
  );

create policy "Unlike: remove your own likes"
  on public.likes for delete
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.likes from anon, authenticated;
grant select, insert, delete on table public.likes to authenticated;
grant all on table public.likes to service_role;
