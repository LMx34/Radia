-- Unique display names.
--
-- No two confirmed profiles may have the same name, ignoring case ("Ben",
-- "ben" and "BEN" clash; accents aren't folded, so "Zoë" and "Zoe" don't).
--
-- A new Google account starts unconfirmed: its profile has the name from its
-- Google account until it confirms one on /welcome. An unconfirmed name isn't
-- reserved, and the account is hidden (not in name search, and no automatic
-- friendships) until it confirms. A sign-up that never confirms is deleted
-- after 24 hours by purge_unconfirmed_accounts, run hourly by Cron, or at
-- once with /welcome's Cancel.
--
-- Every profile that exists already counts as confirmed, so no existing
-- account is ever purged, and their names are reserved from now on. (There
-- were no duplicate names when this was written. If there were, creating the
-- index below would fail and nothing would change.)


-- ---------------------------------------------------------------------------
-- The flag, and the rule
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column name_confirmed boolean not null default true;

comment on column public.profiles.name_confirmed is
  'False for a new Google account until it confirms its name on /welcome. Only the server and database functions change it.';

-- Readable by the person (and whoever may read their profile), never
-- changed through the Data API.
grant select (name_confirmed) on table public.profiles to authenticated;

create unique index profiles_display_name_unique
  on public.profiles (lower(display_name))
  where name_confirmed;


-- ---------------------------------------------------------------------------
-- New accounts
-- ---------------------------------------------------------------------------

-- True when an account's only logins are Google ones: a new Google sign-up,
-- as opposed to an email account (or an email account linked to Google).
create or replace function private.google_only(app_metadata jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    case
      when jsonb_typeof(app_metadata -> 'providers') = 'array' then
        (app_metadata -> 'providers') ? 'google'
        and not (app_metadata -> 'providers') ? 'email'
      else app_metadata ->> 'provider' = 'google'
    end,
    false
  );
$$;

revoke all on function private.google_only(jsonb) from public, anon, authenticated;


-- As before, except that a new Google account starts unconfirmed, and isn't
-- made the owner's friend until it confirms (confirm_my_name). An email
-- account whose name is taken can't be created: the insert fails with 23505.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  confirmed boolean := not private.google_only(new.raw_app_meta_data);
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
    confirmed
  );

  insert into public.personal_codes (user_id, code)
  values (new.id, private.new_code());

  if confirmed then
    perform private.befriend_owner(new.id);
  end if;

  return new;
end;
$$;


-- Makes someone the owner's friend, while the owner switch is on.
create or replace function private.befriend_owner(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_account uuid;
  befriend boolean;
begin
  select app_settings.owner_id, app_settings.auto_friend_owner
  into owner_account, befriend
  from public.app_settings;

  if befriend and owner_account is not null and owner_account <> p_user_id then
    perform private.befriend(p_user_id, owner_account);
  end if;
end;
$$;

revoke all on function private.befriend_owner(uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- What the app calls
-- ---------------------------------------------------------------------------

-- The server's check before an email sign-up: does a confirmed profile have
-- this name, ignoring case (spaces tidied first)? Secret key only.
create or replace function public.display_name_taken(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where profiles.name_confirmed
      and lower(profiles.display_name)
        = lower(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')))
  );
$$;

revoke all on function public.display_name_taken(text) from public, anon, authenticated;
grant execute on function public.display_name_taken(text) to service_role;


-- /welcome: the caller saves the name they'll go by and is confirmed. The
-- first time, they also become the owner's friend (if the switch is on).
-- A taken name raises 23505 (unique_violation) and changes nothing.
create or replace function public.confirm_my_name(p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  was_confirmed boolean;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;

  select profiles.name_confirmed into was_confirmed
  from public.profiles
  where profiles.id = me
  for update;

  if was_confirmed is null then
    raise exception 'No profile for this account.' using errcode = 'P0002';
  end if;

  update public.profiles
  set display_name = btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')),
      name_confirmed = true
  where profiles.id = me;

  if not was_confirmed then
    perform private.befriend_owner(me);
  end if;
end;
$$;

revoke all on function public.confirm_my_name(text) from public, anon;
grant execute on function public.confirm_my_name(text) to authenticated;


-- Deletes the Google sign-ups that never confirmed their name, made more
-- than p_older_than ago, and says how many. Never an account with an email
-- login, or a confirmed one (every account from before this migration is
-- confirmed). Secret key and Cron only.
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
      and users.created_at < now() - p_older_than
    returning users.id
  )
  select count(*)::integer into deleted from gone;
  return deleted;
end;
$$;

revoke all on function public.purge_unconfirmed_accounts(interval) from public, anon, authenticated;
grant execute on function public.purge_unconfirmed_accounts(interval) to service_role;

select cron.schedule(
  'radia-purge-unconfirmed-accounts',
  '17 * * * *',
  'select public.purge_unconfirmed_accounts()'
);


-- ---------------------------------------------------------------------------
-- Name search: as before, without unconfirmed accounts
-- ---------------------------------------------------------------------------

create or replace function public.search_people(p_query text)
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
      and profiles.name_confirmed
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


-- Let the Data API see the changes straight away.
notify pgrst, 'reload schema';
