-- Logging in and signing up with Google.
--
-- Supabase's "Allow new users to sign up" has to be on for Google to create
-- accounts, which would also let anyone sign up with an email and password
-- through the public key. This "before user created" auth hook keeps that
-- shut: it lets through Google accounts and refuses everything else.
-- Supabase doesn't run it for accounts made with the secret key (Radia's
-- server sign-up, scripts), which the server labels created_by =
-- 'radia-server' in app_metadata; the hook would allow those too.
--
-- Switch it on in the dashboard (Authentication → Hooks → Before User
-- Created → Postgres → public.before_user_created) BEFORE turning on
-- "Allow new users to sign up".

create or replace function public.before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  app_metadata jsonb := coalesce(event -> 'user' -> 'app_metadata', '{}'::jsonb);
begin
  if app_metadata ->> 'provider' = 'google'
     or app_metadata ->> 'created_by' = 'radia-server' then
    return '{}'::jsonb;
  end if;

  return jsonb_build_object(
    'error', jsonb_build_object(
      'http_code', 403,
      'message', 'Sign-ups go through the Radia app.'
    )
  );
end;
$$;

comment on function public.before_user_created(jsonb) is
  'Auth hook: only Google accounts and accounts made by Radia''s server may be created.';

-- Only Supabase's auth service runs it (and the secret key, for the tests).
grant usage on schema public to supabase_auth_admin;
revoke all on function public.before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.before_user_created(jsonb) to supabase_auth_admin, service_role;


-- A name as a new profile starts with: spaces collapsed and trimmed, cut to
-- 30 characters, or null if nothing's left.
create or replace function private.tidy_new_name(raw text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(btrim(left(btrim(regexp_replace(raw, '\s+', ' ', 'g')), 30)), '');
$$;

revoke all on function private.tidy_new_name(text) from public, anon, authenticated;


-- New accounts' profiles: as before, plus Google's names. display_name (from
-- Radia's sign-up) first, then Google's full_name, then its name, each tidied
-- and cut to 30 characters, then the email's first part, then "Friend".
-- Everything else is unchanged.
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
      private.tidy_new_name(new.raw_user_meta_data ->> 'display_name'),
      private.tidy_new_name(new.raw_user_meta_data ->> 'full_name'),
      private.tidy_new_name(new.raw_user_meta_data ->> 'name'),
      private.tidy_new_name(split_part(new.email, '@', 1)),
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


-- Let the Data API see the new function straight away.
notify pgrst, 'reload schema';
