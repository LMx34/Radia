-- Connecting a Radia account to the person's own Spotify account
-- (docs: .claude/rules/database.md, "spotify_connections").
--
-- - spotify_connections holds each account's connection: the Spotify user,
--   the permissions granted and both tokens, encrypted by the app (AES-256-GCM
--   under SPOTIFY_TOKEN_KEY, which the database never sees). Only the server's
--   secret key reads or writes it: row-level security with no policies, and
--   no grants for anon or authenticated.
-- - profiles gets two flags, hidden from everyone signed in (the owner
--   included) by column grants:
--     spotify_connected_at          kept in step with spotify_connections by
--                                   a trigger; nothing else sets it
--     spotify_prompt_dismissed_at   "Don't ask again" on Home's prompt
-- - my_spotify_status() is how the owner reads their own: connected or not,
--   the Spotify name, and whether they dismissed the prompt. Never tokens.
-- - dismiss_my_spotify_prompt() sets the caller's "Don't ask again", once.

create table public.spotify_connections (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  spotify_user_id text not null unique
    constraint spotify_connections_spotify_user_id_length check (char_length(spotify_user_id) between 1 and 255),
  spotify_display_name text
    constraint spotify_connections_display_name_length check (char_length(spotify_display_name) <= 255),
  scopes text[] not null default '{}',
  access_token text not null,
  refresh_token text not null,
  access_expires_at timestamptz not null,
  -- When the person last authorised Radia. Spotify's refresh tokens expire
  -- 6 months after this, and refreshing doesn't extend it.
  authorised_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.spotify_connections is
  'Each account''s Spotify connection (tokens encrypted by the app). Secret key only.';

alter table public.spotify_connections enable row level security;
revoke all on table public.spotify_connections from public, anon, authenticated;
grant all on table public.spotify_connections to service_role;

-- The two flags on profiles. profiles is read through column grants (only
-- named columns), so new columns are hidden unless granted. Revoked as well,
-- to make it explicit.
alter table public.profiles
  add column spotify_connected_at timestamptz,
  add column spotify_prompt_dismissed_at timestamptz;

revoke select (spotify_connected_at, spotify_prompt_dismissed_at) on table public.profiles from anon, authenticated;
revoke update (spotify_connected_at, spotify_prompt_dismissed_at) on table public.profiles from anon, authenticated;

-- Keeps profiles.spotify_connected_at in step: set when a connection is
-- added (or moved to another account), cleared when it's removed. A
-- reconnection that updates the row keeps the first time.
create function private.sync_spotify_connected()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('DELETE', 'UPDATE') and (tg_op = 'DELETE' or new.user_id is distinct from old.user_id) then
    update public.profiles set spotify_connected_at = null where id = old.user_id;
  end if;
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.user_id is distinct from old.user_id) then
    update public.profiles set spotify_connected_at = now() where id = new.user_id;
  end if;
  return null;
end;
$$;

revoke all on function private.sync_spotify_connected() from public, anon, authenticated;

create trigger spotify_connections_sync_profile
  after insert or update of user_id or delete on public.spotify_connections
  for each row execute function private.sync_spotify_connected();

-- The caller's own status. Refuses a logged-out caller.
create function public.my_spotify_status()
returns table (connected boolean, spotify_display_name text, prompt_dismissed boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  return query
    select
      c.user_id is not null,
      c.spotify_display_name,
      p.spotify_prompt_dismissed_at is not null
    from public.profiles p
    left join public.spotify_connections c on c.user_id = p.id
    where p.id = me;
end;
$$;

revoke all on function public.my_spotify_status() from public, anon;
grant execute on function public.my_spotify_status() to authenticated, service_role;

-- "Don't ask again": sets the caller's flag, keeping the first time.
create function public.dismiss_my_spotify_prompt()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  update public.profiles
    set spotify_prompt_dismissed_at = now()
    where id = me and spotify_prompt_dismissed_at is null;
end;
$$;

revoke all on function public.dismiss_my_spotify_prompt() from public, anon;
grant execute on function public.dismiss_my_spotify_prompt() to authenticated, service_role;
