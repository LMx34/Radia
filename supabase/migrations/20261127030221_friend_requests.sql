-- Radia, Stage 5: finding friends by name, and friend requests.
--
-- Until now the only way to become friends was a personal code (or its QR
-- code or link). Now people can also search for anyone on Radia by name and
-- send them a friend request. The other person accepts or declines it on
-- their People page. Accepting makes them mutual friends, just as a code
-- does. If two people ask each other, they become friends straight away.
--
-- What strangers can see changes only a little: a search or a friend
-- request shows someone's name and current profile photo, and nothing else.
-- Songs, profiles and past picks are still only for friends and
-- group-mates, as before.
--
-- As before, people can only read the new table. Every change goes through
-- the functions below, which check the rules.


-- ===========================================================================
-- The table
-- ===========================================================================

create table public.friend_requests (
  from_id uuid not null references public.profiles (id) on delete cascade,
  to_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (from_id, to_id),
  constraint friend_requests_not_yourself check (from_id <> to_id)
);

comment on table public.friend_requests is
  'Friend requests waiting for an answer. Accepting one makes a friendship; declining or cancelling one just removes it.';

-- Finding the requests someone has been sent.
create index friend_requests_to_id_idx on public.friend_requests (to_id);

alter table public.friend_requests enable row level security;

create policy "See the friend requests you've sent or been sent"
  on public.friend_requests for select
  to authenticated
  using (from_id = (select auth.uid()) or to_id = (select auth.uid()));

revoke all on table public.friend_requests from anon, authenticated;
grant select on table public.friend_requests to authenticated;
grant all on table public.friend_requests to service_role;


-- ===========================================================================
-- Helpers (private)
-- ===========================================================================

-- How someone ("me") is linked to another person:
--   'friend'    friends
--   'received'  the other person has asked to be my friend
--   'sent'      I've asked to be their friend
--   'none'      none of these (we may still be in a group together)
create function private.relation(me uuid, person uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1 from public.friendships
      where friendships.user_id = me and friendships.friend_id = person
    ) then 'friend'
    when exists (
      select 1 from public.friend_requests
      where friend_requests.from_id = person and friend_requests.to_id = me
    ) then 'received'
    when exists (
      select 1 from public.friend_requests
      where friend_requests.from_id = me and friend_requests.to_id = person
    ) then 'sent'
    else 'none'
  end
$$;

-- Once two people are friends (however it happened: a request, or a code),
-- any requests between them have done their job.
create function private.after_friendship_made()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.friend_requests
  where (friend_requests.from_id = new.user_id and friend_requests.to_id = new.friend_id)
     or (friend_requests.from_id = new.friend_id and friend_requests.to_id = new.user_id);
  return null;
end;
$$;

create trigger friendships_after_insert
  after insert on public.friendships
  for each row execute function private.after_friendship_made();

-- Whether a stored photo is someone's current profile photo.
create function private.is_profile_photo(path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where profiles.avatar_url = path)
$$;

revoke all on function private.relation(uuid, uuid) from public;
revoke all on function private.after_friendship_made() from public;
revoke all on function private.is_profile_photo(text) from public;
-- The photo rule below runs as the signed-in person, so it needs this one.
grant execute on function private.is_profile_photo(text) to authenticated;


-- ===========================================================================
-- Profile photos
-- ===========================================================================

-- As well as their people's photos, everyone signed in can now see each
-- person's current profile photo, because search results and friend
-- requests show it. Anything else in someone's folder (an old photo that
-- wasn't tidied away, say) stays private to their people.
drop policy "See the photos of people you're connected to" on storage.objects;
create policy "See your people's photos, and everyone's current profile photo"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'avatars'
    and (
      (storage.foldername(name))[1] in (select person::text from private.my_people() as person)
      or private.is_profile_photo(name)
    )
  );


-- ===========================================================================
-- What people can do (the app calls these as the signed-in person)
-- ===========================================================================

-- "Find friends": people on Radia whose name contains what was typed (at
-- least 2 letters; capitals don't matter). Anyone signed in can search
-- everyone, but only sees names and current profile photos, plus:
--   relation:  how you're linked (see private.relation)
--   connected: true if you already see each other's songs (friends, or in
--              a group together), so their profile can be opened
-- At most 10 people: names that start with it first, then names with a word
-- that starts with it, then the rest, alphabetically.
create function public.search_people(p_query text)
returns table (person_id uuid, person_name text, person_photo text, relation text, connected boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  term text := lower(btrim(regexp_replace(coalesce(p_query, ''), '\s+', ' ', 'g')));
  -- What was typed, with LIKE's wildcards (% and _) made into plain letters.
  pattern text;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if char_length(term) < 2 then
    return;
  end if;
  pattern := replace(replace(replace(left(term, 50), '\', '\\'), '%', '\%'), '_', '\_');

  return query
    select
      profiles.id,
      profiles.display_name,
      profiles.avatar_url,
      private.relation(me, profiles.id),
      profiles.id in (select private.my_people())
    from public.profiles
    where profiles.id <> me
      and lower(profiles.display_name) like ('%' || pattern || '%')
    order by
      case
        when lower(profiles.display_name) like (pattern || '%') then 0
        when lower(profiles.display_name) like ('% ' || pattern || '%') then 1
        else 2
      end,
      lower(profiles.display_name),
      profiles.id
    limit 10;
end;
$$;

-- "Add friend": asks someone to be your friend. Returns how you're now
-- linked: 'sent' (they'll see the request on their People page), or
-- 'friend' (you were friends already, or they'd already asked you, so now
-- you are).
create function public.send_friend_request(p_person_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  linked text;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if p_person_id = me then
    raise exception 'You can''t send yourself a friend request.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where profiles.id = p_person_id) then
    raise exception 'There''s nobody on Radia with that id.' using errcode = 'P0002';
  end if;

  linked := private.relation(me, p_person_id);
  if linked = 'received' then
    -- They'd already asked you, so that's a yes from both of you. (Making
    -- the friendship removes the request.)
    perform private.befriend(me, p_person_id);
  elsif linked = 'none' then
    insert into public.friend_requests (from_id, to_id)
    values (me, p_person_id)
    on conflict do nothing;
  end if;
  return private.relation(me, p_person_id);
end;
$$;

-- "Accept": says yes to someone's friend request, so you become mutual
-- friends. Returns how you're now linked: 'friend', or (if the request had
-- gone, because they took it back, say) whatever you are now.
create function public.accept_friend_request(p_person_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  removed integer;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  delete from public.friend_requests
  where friend_requests.from_id = p_person_id and friend_requests.to_id = me;
  get diagnostics removed = row_count;
  if removed > 0 then
    perform private.befriend(me, p_person_id);
  end if;
  return private.relation(me, p_person_id);
end;
$$;

-- "Decline": says no to someone's friend request. They aren't told; the
-- request just goes (and they could ask again). Returns how you're now
-- linked.
create function public.decline_friend_request(p_person_id uuid)
returns text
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
  delete from public.friend_requests
  where friend_requests.from_id = p_person_id and friend_requests.to_id = me;
  return private.relation(me, p_person_id);
end;
$$;

-- Takes back a friend request you sent. Returns how you're now linked.
create function public.cancel_friend_request(p_person_id uuid)
returns text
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
  delete from public.friend_requests
  where friend_requests.from_id = me and friend_requests.to_id = p_person_id;
  return private.relation(me, p_person_id);
end;
$$;

-- The friend requests waiting for your answer, newest first, with each
-- sender's name and current profile photo.
--   connected: true if you're already in a group together, so their
--              profile can be opened
create function public.my_friend_requests()
returns table (person_id uuid, person_name text, person_photo text, requested_at timestamptz, connected boolean)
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
  return query
    select
      profiles.id,
      profiles.display_name,
      profiles.avatar_url,
      friend_requests.created_at,
      profiles.id in (select private.my_people())
    from public.friend_requests
    join public.profiles on profiles.id = friend_requests.from_id
    where friend_requests.to_id = me
    order by friend_requests.created_at desc, profiles.id;
end;
$$;

-- Signed-in people can use all of these; logged-out visitors can't.
revoke all on function public.search_people(text) from public, anon;
revoke all on function public.send_friend_request(uuid) from public, anon;
revoke all on function public.accept_friend_request(uuid) from public, anon;
revoke all on function public.decline_friend_request(uuid) from public, anon;
revoke all on function public.cancel_friend_request(uuid) from public, anon;
revoke all on function public.my_friend_requests() from public, anon;

grant execute on function public.search_people(text) to authenticated;
grant execute on function public.send_friend_request(uuid) to authenticated;
grant execute on function public.accept_friend_request(uuid) to authenticated;
grant execute on function public.decline_friend_request(uuid) to authenticated;
grant execute on function public.cancel_friend_request(uuid) to authenticated;
grant execute on function public.my_friend_requests() to authenticated;


-- Let the Data API see the new table and functions straight away.
notify pgrst, 'reload schema';
