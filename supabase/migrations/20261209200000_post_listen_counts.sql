-- Listen counts on posts: a small pill in each post's header says how many
-- different people have played its 30-second preview in Radia ("4 listens").
--
-- - post_listens: one row per listener per post. Written only by
--   record_post_listen(), for the caller. Nobody reads or writes it through
--   the API, the post's owner included: who listened never leaves the
--   database, only the number does (post_listen_counts()).
-- - record_post_listen(pick_id): a fresh play of a post's preview (from POST
--   /api/playbacks). Records the caller once, and only for a revealed pick
--   they may already see that isn't their own; anything else does nothing,
--   without an error.
-- - post_listen_counts(pick_ids): for each revealed pick the caller may see,
--   how many different people other than the poster have listened. Numbers
--   only. The count can include listeners the caller isn't connected to.
--
-- Neither says anything about a pick for the upcoming reveal. The picks
-- table's own rules don't change.

create table public.post_listens (
  pick_id uuid not null references public.picks (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  first_listened_at timestamptz not null default now(),
  -- One row per person per post, however often they play it.
  primary key (pick_id, user_id)
);

comment on table public.post_listens is
  'Who has played a post''s preview: one row per listener per post, never the poster. Written only by record_post_listen(); read only as counts, by post_listen_counts().';

-- Deleting an account removes its listens.
create index post_listens_user_id_idx on public.post_listens (user_id);

alter table public.post_listens enable row level security;
revoke all on table public.post_listens from anon, authenticated;
grant all on table public.post_listens to service_role;

-- A fresh play of a post's preview. Records the caller as a listener when the
-- pick is revealed, its poster is one of the caller's people (so the caller
-- may already see it) and it isn't the caller's own. Otherwise, including an
-- unknown ID, it does nothing and raises nothing, so it tells the caller
-- nothing about picks they can't see.
create function public.record_post_listen(pick_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  insert into public.post_listens (pick_id, user_id)
    select post.id, me
    from public.picks as post
    where post.id = record_post_listen.pick_id
      and post.reveal_at <= now()
      and post.user_id <> me
      and post.user_id in (select private.my_people())
    on conflict do nothing;
end;
$$;

comment on function public.record_post_listen(uuid) is
  'Records the caller as a listener of a revealed pick they can see that isn''t their own, once. Does nothing (without an error) for any other ID.';

revoke all on function public.record_post_listen(uuid) from public, anon;
grant execute on function public.record_post_listen(uuid) to authenticated;

-- For each revealed pick the caller may see (at most 200 IDs): how many
-- different people other than the poster have listened, 0 included.
create function public.post_listen_counts(pick_ids uuid[])
returns table (pick_id uuid, listeners integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if cardinality(post_listen_counts.pick_ids) > 200 then
    raise exception 'At most 200 picks at a time' using errcode = '22023';
  end if;

  return query
  select
    post.id,
    (
      select count(*)::integer
      from public.post_listens as listen
      where listen.pick_id = post.id
        and listen.user_id <> post.user_id
    )
  from public.picks as post
  where post.id = any (post_listen_counts.pick_ids)
    and post.reveal_at <= now()
    and post.user_id in (select private.my_people());
end;
$$;

comment on function public.post_listen_counts(uuid[]) is
  'For each revealed pick the caller can see (at most 200 IDs): how many different people other than the poster have played its preview. Numbers only, never who; never answers for an upcoming pick.';

revoke all on function public.post_listen_counts(uuid[]) from public, anon;
grant execute on function public.post_listen_counts(uuid[]) to authenticated;
