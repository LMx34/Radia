-- Unique display names, continued: decide whether a new account's name is
-- confirmed once the account is fully made, not at its first insert.
--
-- A real Google sign-up has provider "google" from its very first insert.
-- But an account made with the secret key (auth.admin.createUser: Radia's
-- server sign-up, scripts and the database tests) is inserted as a plain
-- email account first, and its app_metadata is saved by an update later in
-- the same transaction. So handle_new_user can't tell yet.
--
-- Instead, every new profile is inserted unconfirmed, and a deferred
-- constraint trigger decides at the end of the transaction that made it:
-- - an account whose logins are all Google stays unconfirmed (it confirms
--   its name on /welcome, through confirm_my_name);
-- - any other account is confirmed and, while the owner switch is on, made
--   the owner's friend. Confirming applies the unique-name rule, so an email
--   account whose name is taken fails to be created at all (23505).
--
-- An earlier version of this migration, applied to the test project only,
-- used an update trigger on auth.users instead; it's removed here.

drop trigger if exists on_auth_user_app_metadata_changed on auth.users;
drop function if exists private.after_user_app_metadata_changed();


-- As in 20261213100000, except that the profile always starts unconfirmed
-- and nobody is befriended here: private.settle_new_profile does both.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, name_confirmed)
  values (
    new.id,
    coalesce(
      private.tidy_new_name(new.raw_user_meta_data ->> 'display_name'),
      private.tidy_new_name(new.raw_user_meta_data ->> 'full_name'),
      private.tidy_new_name(new.raw_user_meta_data ->> 'name'),
      private.tidy_new_name(split_part(new.email, '@', 1)),
      'Friend'
    ),
    false
  );

  insert into public.personal_codes (user_id, code)
  values (new.id, private.new_code());

  return new;
end;
$$;


-- Runs at the end of the transaction that made a profile (see above).
create or replace function private.settle_new_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  app_metadata jsonb;
begin
  select users.raw_app_meta_data into app_metadata
  from auth.users
  where users.id = new.id;

  if not private.google_only(app_metadata) then
    update public.profiles
    set name_confirmed = true
    where profiles.id = new.id
      and not profiles.name_confirmed;

    perform private.befriend_owner(new.id);
  end if;

  return null;
end;
$$;

revoke all on function private.settle_new_profile() from public, anon, authenticated;

drop trigger if exists profiles_settle_new on public.profiles;
create constraint trigger profiles_settle_new
  after insert on public.profiles
  deferrable initially deferred
  for each row
  execute function private.settle_new_profile();


-- ---------------------------------------------------------------------------
-- Confirmed in the login, confirmed in the profile
-- ---------------------------------------------------------------------------
--
-- /welcome marks a login confirmed (app_metadata name_confirmed: true) after
-- confirm_my_name. But while this rolls out, the app's older code confirms a
-- name without confirm_my_name: it renames the profile and marks the login
-- only. So when a login is marked confirmed, its profile is confirmed too,
-- and made the owner's friend as confirm_my_name would. If someone else has
-- the name by then, the mark is taken off again instead, so the proxy sends
-- them back to /welcome to choose another (rather than leaving the account
-- half-made, hidden but never cleared away).

drop trigger if exists on_auth_user_name_confirmed on auth.users;
drop function if exists private.after_login_name_confirmed();

create or replace function private.before_login_name_confirmed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.raw_app_meta_data ->> 'name_confirmed' = 'true'
     and coalesce(old.raw_app_meta_data ->> 'name_confirmed', '') <> 'true' then
    begin
      update public.profiles
      set name_confirmed = true
      where profiles.id = new.id
        and not profiles.name_confirmed;

      if found then
        perform private.befriend_owner(new.id);
      end if;
    exception when unique_violation then
      new.raw_app_meta_data := new.raw_app_meta_data - 'name_confirmed';
    end;
  end if;
  return new;
end;
$$;

revoke all on function private.before_login_name_confirmed() from public, anon, authenticated;

create trigger on_auth_user_name_confirmed
  before update of raw_app_meta_data on auth.users
  for each row
  execute function private.before_login_name_confirmed();


-- As in 20261213100000, but never an account whose login says its name is
-- confirmed, even if its profile doesn't (see above).
create or replace function public.purge_unconfirmed_accounts(p_older_than interval default '24 hours')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  deleted integer;
begin
  with gone as (
    delete from auth.users
    using public.profiles
    where profiles.id = users.id
      and not profiles.name_confirmed
      and private.google_only(users.raw_app_meta_data)
      and coalesce(users.raw_app_meta_data ->> 'name_confirmed', '') <> 'true'
      and users.created_at < now() - p_older_than
    returning users.id
  )
  select count(*)::integer into deleted from gone;
  return deleted;
end;
$$;


-- ---------------------------------------------------------------------------
-- No connections for unconfirmed accounts
-- ---------------------------------------------------------------------------
--
-- An unconfirmed account's name isn't reserved, so it could match a
-- confirmed person's. It's hidden from search, and here it's kept from
-- reaching anyone in any other way too (friend requests, friendships by code
-- or invite, joining or creating groups) until it confirms its name, whatever
-- function or route tries. 42501, like the app's other refusals.

create or replace function private.refuse_unconfirmed_people()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  people uuid[];
begin
  if tg_table_name = 'friend_requests' then
    people := array[new.from_id, new.to_id];
  elsif tg_table_name = 'friendships' then
    people := array[new.user_id, new.friend_id];
  else
    people := array[new.user_id];
  end if;

  if exists (
    select 1 from public.profiles
    where profiles.id = any (people)
      and not profiles.name_confirmed
  ) then
    raise exception 'Please confirm your name first.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.refuse_unconfirmed_people() from public, anon, authenticated;

drop trigger if exists friend_requests_confirmed_only on public.friend_requests;
create trigger friend_requests_confirmed_only
  before insert on public.friend_requests
  for each row execute function private.refuse_unconfirmed_people();

drop trigger if exists friendships_confirmed_only on public.friendships;
create trigger friendships_confirmed_only
  before insert on public.friendships
  for each row execute function private.refuse_unconfirmed_people();

drop trigger if exists group_members_confirmed_only on public.group_members;
create trigger group_members_confirmed_only
  before insert on public.group_members
  for each row execute function private.refuse_unconfirmed_people();
