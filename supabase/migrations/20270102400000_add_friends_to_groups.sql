-- Radia: adding friends straight to a group (Lewis, 2 January 2027).
--
-- - add_friends_to_group(): any member adds their own friends, who are in
--   straight away. Codes and QR codes still work as before.
-- - friends_to_add(): the friends you could still add, and whether each lets
--   friends add them.
-- - "Friends can add me to groups" (Settings) is a preference,
--   friendsCanAddToGroups, changed with set_my_preference(). On unless it's
--   false. Only its owner reads it, but friends_to_add() tells your friends
--   when it's off.
-- - unseen_group_adds: groups someone else put you in that you haven't opened
--   yet (the "New" tag and the dot). Only you can read your own.
-- - notification_settings.group_add: the notification's switch, on by default.
--
-- Who added whom isn't kept anywhere: only the notification says.

-- ===========================================================================
-- Groups you've been added to and haven't opened
-- ===========================================================================

-- Goes with the membership, so leaving or being removed clears it.
create table public.unseen_group_adds (
  group_id uuid not null,
  user_id uuid not null,
  primary key (group_id, user_id),
  foreign key (group_id, user_id) references public.group_members (group_id, user_id) on delete cascade
);

comment on table public.unseen_group_adds is
  'Groups a friend has added someone to, until they open the group. Written only by add_friends_to_group(); each person reads and clears only their own.';

create index unseen_group_adds_user_id_idx on public.unseen_group_adds (user_id);

alter table public.unseen_group_adds enable row level security;

create policy "See the groups you've just been added to"
  on public.unseen_group_adds for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "Clear your own once you've opened the group"
  on public.unseen_group_adds for delete
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.unseen_group_adds from anon, authenticated;
grant select, delete on table public.unseen_group_adds to authenticated;
grant all on table public.unseen_group_adds to service_role;

-- ===========================================================================
-- Adding friends
-- ===========================================================================

-- "Friends can add me to groups". Not for people to ask about directly.
create function private.friends_can_add_to_groups(person uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select profiles.preferences -> 'friendsCanAddToGroups' from public.profiles where profiles.id = person),
    'true'::jsonb
  ) <> 'false'::jsonb
$$;

revoke all on function private.friends_can_add_to_groups(uuid) from public, anon, authenticated;

create function public.friends_to_add(p_group_id uuid)
returns table (person_id uuid, person_name text, person_photo text, can_add boolean)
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
  if not exists (
    select 1 from public.group_members
    where group_members.group_id = p_group_id and group_members.user_id = me
  ) then
    raise exception 'You''re not in that group.' using errcode = '42501';
  end if;

  return query
    select friend.id, friend.display_name, friend.avatar_url, private.friends_can_add_to_groups(friend.id)
    from public.friendships
    join public.profiles as friend on friend.id = friendships.friend_id
    where friendships.user_id = me
      and friend.name_confirmed
      and not exists (
        select 1 from public.group_members
        where group_members.group_id = p_group_id and group_members.user_id = friend.id
      )
    order by lower(friend.display_name), friend.id;
end;
$$;

comment on function public.friends_to_add(uuid) is
  'The caller''s friends who aren''t in this group yet, and whether each lets friends add them to groups. Members of the group only.';

revoke all on function public.friends_to_add(uuid) from public, anon;
grant execute on function public.friends_to_add(uuid) to authenticated;

-- Adds them, and returns who was really added: anyone who isn't the caller's
-- friend, has turned it off or is already in is quietly left out.
create function public.add_friends_to_group(p_group_id uuid, p_friend_ids uuid[])
returns table (added_id uuid)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if cardinality(p_friend_ids) > 200 then
    raise exception 'At most 200 friends at a time' using errcode = '22023';
  end if;
  -- Held until this is done, so the caller can't leave (and, as the last one
  -- in, delete the group) halfway through.
  perform 1 from public.group_members
  where group_members.group_id = p_group_id and group_members.user_id = me
  for key share;
  if not found then
    raise exception 'You''re not in that group.' using errcode = '42501';
  end if;

  return query
    with added as (
      insert into public.group_members (group_id, user_id)
      select p_group_id, friendships.friend_id
      from public.friendships
      join public.profiles as friend on friend.id = friendships.friend_id
      where friendships.user_id = me
        and friendships.friend_id = any (p_friend_ids)
        and friend.name_confirmed
        and private.friends_can_add_to_groups(friendships.friend_id)
      -- Always the same order, so two people adding the same friends at once
      -- can't block each other.
      order by friendships.friend_id
      on conflict do nothing
      returning group_members.user_id
    ),
    noted as (
      insert into public.unseen_group_adds (group_id, user_id)
      select p_group_id, added.user_id from added
      on conflict do nothing
    )
    select added.user_id from added;
end;
$$;

comment on function public.add_friends_to_group(uuid, uuid[]) is
  'Puts the caller''s friends in a group the caller is in, at most 200 at a time, and returns the ones really added. Leaves out anyone who isn''t their friend, has turned off being added, or is already in.';

revoke all on function public.add_friends_to_group(uuid, uuid[]) from public, anon;
grant execute on function public.add_friends_to_group(uuid, uuid[]) to authenticated;

-- ===========================================================================
-- The notification's switch
-- ===========================================================================

alter table public.notification_settings
  add column group_add boolean not null default true;

create or replace function public.set_notification_setting(p_kind text, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if p_kind is null
    or p_kind not in ('reminder', 'reveal', 'friend_request', 'request_accepted', 'group_add', 'comment', 'golden_record', 'mix')
    or p_on is null then
    raise exception 'There''s no such notification switch.' using errcode = '22023';
  end if;

  insert into public.notification_settings (user_id) values (me) on conflict (user_id) do nothing;
  update public.notification_settings
  set reminder = case when p_kind = 'reminder' then p_on else reminder end,
      reveal = case when p_kind = 'reveal' then p_on else reveal end,
      friend_request = case when p_kind = 'friend_request' then p_on else friend_request end,
      request_accepted = case when p_kind = 'request_accepted' then p_on else request_accepted end,
      group_add = case when p_kind = 'group_add' then p_on else group_add end,
      comment = case when p_kind = 'comment' then p_on else comment end,
      golden_record = case when p_kind = 'golden_record' then p_on else golden_record end,
      mix = case when p_kind = 'mix' then p_on else mix end
  where notification_settings.user_id = me;
end;
$$;

notify pgrst, 'reload schema';
