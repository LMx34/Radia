-- Radia, Stage 3: friends and groups.
--
-- Until now, everyone could see everyone. From now on, people only see each
-- other when they're connected: friends, or members of at least one shared
-- group. That covers profiles, photos, picks (once revealed) and comments.
-- It's enforced here in the database, so it holds even if the app has a bug
-- or someone calls the database directly.
--
-- How people connect:
-- - Everyone has a personal code. Entering someone's code makes you mutual
--   friends straight away. There are no friend requests.
-- - Every group has an invite code. Entering it puts you in the group.
-- - Sign-up needs one of these codes. The app checks it, creates the
--   account, then connects it with connect_new_account() below.
--
-- The app owner's account lives in app_settings, with a switch that makes
-- every new account the owner's friend automatically.
--
-- People can only read the new tables. Every change goes through the
-- functions at the end of this file, which check the rules.


-- ===========================================================================
-- Building blocks
-- ===========================================================================

-- Random bytes for codes come from pgcrypto (already switched on in Supabase).
create extension if not exists pgcrypto with schema extensions;

-- Helpers for the privacy rules. This schema isn't reachable through the
-- API, so nobody can call these directly.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;


-- ===========================================================================
-- Tables
-- ===========================================================================

-- Everyone's personal code. Only its owner can read it.
create table public.personal_codes (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  code text not null
    constraint personal_codes_code_unique unique
    constraint personal_codes_code_format check (code ~ '^[A-HJKMNP-Z2-9]{8}$'),
  created_at timestamptz not null default now()
);

comment on table public.personal_codes is
  'Each person''s personal code. Entering it makes you their friend.';

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null
    constraint groups_name_length
    check (char_length(name) between 1 and 30 and btrim(name) <> ''),
  colour text not null
    constraint groups_colour_choice
    check (colour in ('coral', 'tangerine', 'amber', 'lime', 'mint', 'sky', 'blue', 'pink')),
  invite_code text not null
    constraint groups_invite_code_unique unique
    constraint groups_invite_code_format check (invite_code ~ '^[A-HJKMNP-Z2-9]{8}$'),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

comment on table public.groups is
  'Groups of friends. Members see each other''s songs, profiles and photos.';
comment on column public.groups.created_by is
  'The group''s creator, who can replace its code and remove members. If they leave, the longest-standing member takes over.';

create table public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

comment on table public.group_members is 'Who is in each group.';

-- Finding someone's groups, and the groups they created.
create index group_members_user_id_idx on public.group_members (user_id);
create index groups_created_by_idx on public.groups (created_by);

create table public.friendships (
  user_id uuid not null references public.profiles (id) on delete cascade,
  friend_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  constraint friendships_not_yourself check (user_id <> friend_id)
);

comment on table public.friendships is
  'Friendships are mutual, so each one is stored twice: once from each person''s side.';

-- Used when an account is deleted.
create index friendships_friend_id_idx on public.friendships (friend_id);

-- Radia's settings: exactly one row. Change them in the Supabase dashboard
-- (Table Editor, app_settings); changes take effect straight away.
create table public.app_settings (
  id boolean primary key default true
    constraint app_settings_one_row check (id),
  owner_id uuid references public.profiles (id) on delete set null,
  auto_friend_owner boolean not null default true,
  updated_at timestamptz not null default now()
);

comment on table public.app_settings is
  'Radia''s settings (one row). Edit them here; they take effect straight away.';
comment on column public.app_settings.owner_id is
  'The app owner''s account: their user id (see Authentication, Users).';
comment on column public.app_settings.auto_friend_owner is
  'true: everyone who signs up automatically becomes the owner''s friend. false: they don''t.';

insert into public.app_settings (id) values (true);

create trigger app_settings_set_updated_at
  before update on public.app_settings
  for each row execute function public.set_updated_at();


-- ===========================================================================
-- Helpers (private)
-- ===========================================================================

-- A new random code: 8 capital letters and digits, leaving out the ones that
-- are easy to mix up (0/O and 1/I/L). Never the same as an existing personal
-- or group code.
create function private.new_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; -- 31 characters
  candidate text;
  random_bytes bytea;
  random_byte integer;
begin
  loop
    candidate := '';
    random_bytes := extensions.gen_random_bytes(32);
    for i in 0..31 loop
      random_byte := get_byte(random_bytes, i);
      -- 248 is 8 x 31. Skipping the 8 values above it keeps every character
      -- equally likely.
      if random_byte < 248 then
        candidate := candidate || substr(alphabet, random_byte % 31 + 1, 1);
        exit when char_length(candidate) = 8;
      end if;
    end loop;
    exit when char_length(candidate) = 8
      and not exists (select 1 from public.personal_codes where personal_codes.code = candidate)
      and not exists (select 1 from public.groups where groups.invite_code = candidate);
  end loop;
  return candidate;
end;
$$;

-- What someone typed, tidied up: capital letters, without spaces or dashes.
create function private.clean_code(typed text)
returns text
language sql
immutable
set search_path = ''
as $$
  select upper(regexp_replace(coalesce(typed, ''), '[^A-Za-z0-9]', '', 'g'))
$$;

-- Everyone the signed-in person is connected to, themselves included: their
-- friends and the members of their groups. The privacy rules use this. It
-- runs with the database's own rights, so the rules can look at friendships
-- and groups without going round in circles.
create function private.my_people()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid())
  union
  select friendships.friend_id
  from public.friendships
  where friendships.user_id = (select auth.uid())
  union
  select others.user_id
  from public.group_members as mine
  join public.group_members as others on others.group_id = mine.group_id
  where mine.user_id = (select auth.uid())
$$;

-- The groups the signed-in person is in.
create function private.my_group_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select group_members.group_id
  from public.group_members
  where group_members.user_id = (select auth.uid())
$$;

-- Makes two people mutual friends. True if they weren't friends already.
create function private.befriend(person uuid, other_person uuid)
returns boolean
language plpgsql
volatile
set search_path = ''
as $$
declare
  added integer;
begin
  insert into public.friendships (user_id, friend_id)
  values (person, other_person), (other_person, person)
  on conflict do nothing;
  get diagnostics added = row_count;
  return added > 0;
end;
$$;

-- After someone leaves a group (or is removed, or their account is deleted):
-- if nobody's left, the group goes; if the creator left, the longest-standing
-- member takes over.
create function private.after_group_member_leaves()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  successor uuid;
begin
  select group_members.user_id into successor
  from public.group_members
  where group_members.group_id = old.group_id
  order by group_members.joined_at, group_members.user_id
  limit 1;

  if successor is null then
    delete from public.groups where groups.id = old.group_id;
  else
    update public.groups
    set created_by = successor
    where groups.id = old.group_id
      and (groups.created_by is null or groups.created_by = old.user_id);
  end if;
  return null;
end;
$$;

create trigger group_members_after_leave
  after delete on public.group_members
  for each row execute function private.after_group_member_leaves();

revoke all on function private.new_code() from public;
revoke all on function private.clean_code(text) from public;
revoke all on function private.my_people() from public;
revoke all on function private.my_group_ids() from public;
revoke all on function private.befriend(uuid, uuid) from public;
revoke all on function private.after_group_member_leaves() from public;
-- The privacy rules run as the signed-in person, so they need these two.
grant execute on function private.my_people() to authenticated;
grant execute on function private.my_group_ids() to authenticated;


-- ===========================================================================
-- Who can see what
-- ===========================================================================

alter table public.personal_codes enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.friendships enable row level security;
-- app_settings has no rules at all, so only the dashboard (and the
-- database's own functions) can read or change it.
alter table public.app_settings enable row level security;

create policy "See your own personal code"
  on public.personal_codes for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "See the groups you're in"
  on public.groups for select
  to authenticated
  using (id in (select private.my_group_ids()));

create policy "See who's in your groups"
  on public.group_members for select
  to authenticated
  using (group_id in (select private.my_group_ids()));

create policy "See your own friendships"
  on public.friendships for select
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on table
  public.personal_codes, public.groups, public.group_members, public.friendships, public.app_settings
  from anon, authenticated;
grant select on table
  public.personal_codes, public.groups, public.group_members, public.friendships
  to authenticated;
grant all on table
  public.personal_codes, public.groups, public.group_members, public.friendships, public.app_settings
  to service_role;

-- Profiles: only people you're connected to (and yourself).
drop policy "Signed-in people can see every profile" on public.profiles;
create policy "See the profiles of people you're connected to"
  on public.profiles for select
  to authenticated
  using (id in (select private.my_people()));

-- Picks: your own at any time; other people's only once revealed, and only
-- if you're connected to them.
drop policy "See your own pick, and everyone's after the reveal" on public.picks;
create policy "See your own pick, and your people's once revealed"
  on public.picks for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or (reveal_at <= now() and user_id in (select private.my_people()))
  );

-- Comments: only on revealed picks you can see, and only those written by
-- people you're connected to. So on a mutual friend's post, you won't see
-- comments from their other friends whom you don't know.
drop policy "See comments on revealed picks" on public.comments;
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
  );

drop policy "Comment on revealed picks, as yourself" on public.comments;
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
  );

-- Photos: only of people you're connected to (and your own).
drop policy "Signed-in people can see profile photos" on storage.objects;
create policy "See the photos of people you're connected to"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] in (select person::text from private.my_people() as person)
  );


-- ===========================================================================
-- What people can do (the app calls these as the signed-in person)
-- ===========================================================================

-- What a code belongs to, without changing anything. Used by the "Add Sam as
-- a friend?" and "Join Uni Crew?" pages, and by sign-up.
--   kind:   'person' or 'group'
--   status: 'new', 'already' (already friends, or already a member) or
--           'yourself' (your own personal code)
-- No row means there's no such code.
create function public.check_code(p_code text)
returns table (kind text, target_id uuid, target_name text, member_count integer, status text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  cleaned text := private.clean_code(p_code);
begin
  return query
    select
      'person'::text,
      personal_codes.user_id,
      profiles.display_name,
      null::integer,
      case
        when personal_codes.user_id = me then 'yourself'
        when exists (
          select 1 from public.friendships
          where friendships.user_id = me and friendships.friend_id = personal_codes.user_id
        ) then 'already'
        else 'new'
      end
    from public.personal_codes
    join public.profiles on profiles.id = personal_codes.user_id
    where personal_codes.code = cleaned;
  if found then
    return;
  end if;

  return query
    select
      'group'::text,
      groups.id,
      groups.name,
      (select count(*)::integer from public.group_members where group_members.group_id = groups.id),
      case
        when exists (
          select 1 from public.group_members
          where group_members.group_id = groups.id and group_members.user_id = me
        ) then 'already'
        else 'new'
      end
    from public.groups
    where groups.invite_code = cleaned;
end;
$$;

-- Makes you and the code's owner mutual friends, straight away.
--   status: 'added', 'already', 'yourself', 'group_code' (that's a group's
--           code: use join_group) or 'not_found'
create function public.add_friend(p_code text)
returns table (status text, target_id uuid, target_name text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  cleaned text := private.clean_code(p_code);
  friend uuid;
  friend_name text;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;

  select personal_codes.user_id, profiles.display_name
  into friend, friend_name
  from public.personal_codes
  join public.profiles on profiles.id = personal_codes.user_id
  where personal_codes.code = cleaned;

  if friend is null then
    if exists (select 1 from public.groups where groups.invite_code = cleaned) then
      return query select 'group_code'::text, null::uuid, null::text;
    else
      return query select 'not_found'::text, null::uuid, null::text;
    end if;
  elsif friend = me then
    return query select 'yourself'::text, friend, friend_name;
  elsif private.befriend(me, friend) then
    return query select 'added'::text, friend, friend_name;
  else
    return query select 'already'::text, friend, friend_name;
  end if;
end;
$$;

-- Puts you in the group whose code this is.
--   status: 'joined', 'already', 'person_code' (that's a personal code: use
--           add_friend) or 'not_found'
create function public.join_group(p_code text)
returns table (status text, target_id uuid, target_name text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  cleaned text := private.clean_code(p_code);
  found_group uuid;
  found_name text;
  added integer;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;

  select groups.id, groups.name
  into found_group, found_name
  from public.groups
  where groups.invite_code = cleaned;

  if found_group is null then
    if exists (select 1 from public.personal_codes where personal_codes.code = cleaned) then
      return query select 'person_code'::text, null::uuid, null::text;
    else
      return query select 'not_found'::text, null::uuid, null::text;
    end if;
    return;
  end if;

  insert into public.group_members (group_id, user_id)
  values (found_group, me)
  on conflict do nothing;
  get diagnostics added = row_count;

  return query
    select case when added > 0 then 'joined' else 'already' end, found_group, found_name;
end;
$$;

-- Makes a new group with you in it, a fresh invite code and its own colour
-- (one your other groups don't use, if possible). Returns the group's id.
create function public.create_group(p_name text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  new_group uuid;
  chosen_colour text;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;

  select colours.colour
  into chosen_colour
  from unnest(array['coral', 'tangerine', 'amber', 'lime', 'mint', 'sky', 'blue', 'pink'])
    as colours (colour)
  order by
    (
      select count(*)
      from public.group_members
      join public.groups on groups.id = group_members.group_id
      where group_members.user_id = me and groups.colour = colours.colour
    ),
    random()
  limit 1;

  -- The table's rules refuse names that are blank or over 30 characters.
  insert into public.groups (name, colour, invite_code, created_by)
  values (
    btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')),
    chosen_colour,
    private.new_code(),
    me
  )
  returning id into new_group;

  insert into public.group_members (group_id, user_id) values (new_group, me);
  return new_group;
end;
$$;

-- Takes you out of a group. (The trigger above hands it on, or tidies it
-- away if you were the last one in it.)
create function public.leave_group(p_group_id uuid)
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
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  delete from public.group_members
  where group_members.group_id = p_group_id and group_members.user_id = me;
end;
$$;

-- The group's creator can take someone else out of it.
create function public.remove_group_member(p_group_id uuid, p_member_id uuid)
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
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.groups where groups.id = p_group_id and groups.created_by = me
  ) then
    raise exception 'Only the group''s creator can remove people.' using errcode = '42501';
  end if;
  if p_member_id = me then
    raise exception 'To leave a group, use leave_group.' using errcode = '22023';
  end if;
  delete from public.group_members
  where group_members.group_id = p_group_id and group_members.user_id = p_member_id;
end;
$$;

-- The group's creator can replace its invite code (if it leaks, say). The
-- old code stops working at once. Returns the new code.
create function public.new_group_code(p_group_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  fresh text;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  update public.groups
  set invite_code = private.new_code()
  where groups.id = p_group_id and groups.created_by = me
  returning invite_code into fresh;
  if fresh is null then
    raise exception 'Only the group''s creator can change its code.' using errcode = '42501';
  end if;
  return fresh;
end;
$$;

-- Replaces your personal code. The old one stops working at once.
create function public.new_personal_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  fresh text;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  insert into public.personal_codes (user_id, code)
  values (me, private.new_code())
  on conflict (user_id) do update set code = excluded.code, created_at = now()
  returning code into fresh;
  return fresh;
end;
$$;

-- Ends a friendship, for both people.
create function public.remove_friend(p_friend_id uuid)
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
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  delete from public.friendships
  where (friendships.user_id = me and friendships.friend_id = p_friend_id)
     or (friendships.user_id = p_friend_id and friendships.friend_id = me);
end;
$$;

-- Sign-up: connects a brand-new account using the code it signed up with.
-- Only the app's server can call this (after checking the code and creating
-- the account). Returns the new friend or group; no row if the code is wrong.
create function public.connect_new_account(p_user_id uuid, p_code text)
returns table (kind text, target_id uuid, target_name text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  cleaned text := private.clean_code(p_code);
  found_id uuid;
  found_name text;
begin
  select personal_codes.user_id, profiles.display_name
  into found_id, found_name
  from public.personal_codes
  join public.profiles on profiles.id = personal_codes.user_id
  where personal_codes.code = cleaned and personal_codes.user_id <> p_user_id;

  if found_id is not null then
    perform private.befriend(p_user_id, found_id);
    return query select 'person'::text, found_id, found_name;
    return;
  end if;

  select groups.id, groups.name
  into found_id, found_name
  from public.groups
  where groups.invite_code = cleaned;

  if found_id is not null then
    insert into public.group_members (group_id, user_id)
    values (found_id, p_user_id)
    on conflict do nothing;
    return query select 'group'::text, found_id, found_name;
  end if;
end;
$$;

-- Signed-in people can use everything above except connect_new_account,
-- which only the app's server can. Logged-out visitors can use none of it.
revoke all on function public.check_code(text) from public, anon;
revoke all on function public.add_friend(text) from public, anon;
revoke all on function public.join_group(text) from public, anon;
revoke all on function public.create_group(text) from public, anon;
revoke all on function public.leave_group(uuid) from public, anon;
revoke all on function public.remove_group_member(uuid, uuid) from public, anon;
revoke all on function public.new_group_code(uuid) from public, anon;
revoke all on function public.new_personal_code() from public, anon;
revoke all on function public.remove_friend(uuid) from public, anon;
revoke all on function public.connect_new_account(uuid, text) from public, anon, authenticated;

grant execute on function public.check_code(text) to authenticated, service_role;
grant execute on function public.add_friend(text) to authenticated;
grant execute on function public.join_group(text) to authenticated;
grant execute on function public.create_group(text) to authenticated;
grant execute on function public.leave_group(uuid) to authenticated;
grant execute on function public.remove_group_member(uuid, uuid) to authenticated;
grant execute on function public.new_group_code(uuid) to authenticated;
grant execute on function public.new_personal_code() to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
grant execute on function public.connect_new_account(uuid, text) to service_role;


-- ===========================================================================
-- New accounts, and the people already here
-- ===========================================================================

-- As before, makes the profile when an account is created. Now it also gives
-- the person their personal code and, while the switch in app_settings is
-- on, makes them the owner's friend.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_account uuid;
  befriend_owner boolean;
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(btrim(left(btrim(new.raw_user_meta_data ->> 'display_name'), 30)), ''),
      nullif(btrim(left(split_part(new.email, '@', 1), 30)), ''),
      'Friend'
    )
  );

  insert into public.personal_codes (user_id, code)
  values (new.id, private.new_code());

  select app_settings.owner_id, app_settings.auto_friend_owner
  into owner_account, befriend_owner
  from public.app_settings;

  if befriend_owner and owner_account is not null and owner_account <> new.id then
    perform private.befriend(new.id, owner_account);
  end if;

  return new;
end;
$$;

-- Personal codes for everyone who already has an account. (Making existing
-- people the owner's friends happens separately, once the owner is chosen:
-- see scripts/set-owner.mjs.)
do $$
declare
  person record;
begin
  for person in select profiles.id from public.profiles loop
    insert into public.personal_codes (user_id, code)
    values (person.id, private.new_code())
    on conflict (user_id) do nothing;
  end loop;
end;
$$;


-- Let the Data API see the new tables and functions straight away.
notify pgrst, 'reload schema';
