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
