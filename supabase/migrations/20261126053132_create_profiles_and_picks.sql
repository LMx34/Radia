-- Radia: profiles and picks, plus the privacy rules that protect them.
--
-- The most important rule: nobody can read someone else's pick before its
-- reveal time. It is enforced here in the database (row-level security), so it
-- holds even if the app has a bug or someone calls the database directly.
--
-- The database only knows each pick's reveal time. The weekly schedule
-- (Sunday 13:00 Brisbane) lives in one constant in the app, and the app works
-- out reveal_at when it saves a pick.


-- ===========================================================================
-- Profiles: one per account, created automatically when the account is made.
-- ===========================================================================

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null
    constraint profiles_display_name_length
    check (char_length(display_name) between 1 and 30 and btrim(display_name) <> ''),
  avatar_url text,
  created_at timestamptz not null default now()
);

comment on table public.profiles is
  'One row per person, created automatically when their account is made.';

alter table public.profiles enable row level security;

create policy "Signed-in people can see every profile"
  on public.profiles for select
  to authenticated
  using (true);

create policy "People can update their own profile"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Logged-out visitors get nothing. Signed-in people can read every profile
-- and change only their own display name. (Photo uploads arrive in Stage 2.)
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (display_name) on table public.profiles to authenticated;
grant all on table public.profiles to service_role;

-- Makes the profile when an account is created, using the name given at
-- sign-up. Falls back to the start of the email address, then to "Friend",
-- so creating an account can never fail here.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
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
  return new;
end;
$$;

-- Only the trigger below runs this. The app and the API never can.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Profiles for accounts made before this table existed (same naming rule).
insert into public.profiles (id, display_name)
select
  id,
  coalesce(
    nullif(btrim(left(btrim(raw_user_meta_data ->> 'display_name'), 30)), ''),
    nullif(btrim(left(split_part(email, '@', 1), 30)), ''),
    'Friend'
  )
from auth.users
on conflict (id) do nothing;


-- ===========================================================================
-- Picks: one song per person per reveal.
-- ===========================================================================

create table public.picks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid()
    references public.profiles (id) on delete cascade,
  reveal_at timestamptz not null,
  spotify_track_id text not null
    constraint picks_spotify_track_id_format
    check (spotify_track_id ~ '^[0-9A-Za-z]{1,64}$'),
  track_name text not null
    constraint picks_track_name_length
    check (char_length(track_name) between 1 and 500),
  artist_name text not null
    constraint picks_artist_name_length
    check (char_length(artist_name) between 1 and 1000),
  album_name text not null
    constraint picks_album_name_length
    check (char_length(album_name) <= 500),
  -- Artwork and links must come from Spotify, so a post can't point elsewhere.
  album_art_url text
    constraint picks_album_art_url_from_spotify
    check (
      char_length(album_art_url) <= 1000
      and album_art_url ~ '^https://([a-z0-9-]+\.)*(scdn\.co|spotifycdn\.com)/'
    ),
  spotify_url text not null
    constraint picks_spotify_url_from_spotify
    check (spotify_url ~ '^https://open\.spotify\.com/track/[0-9A-Za-z]{1,64}$'),
  caption text
    constraint picks_caption_length
    check (char_length(caption) <= 150),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint picks_one_per_person_per_reveal unique (user_id, reveal_at)
);

comment on table public.picks is
  'One song per person per reveal. Hidden from everyone else until reveal_at.';
comment on column public.picks.reveal_at is
  'When this pick is revealed. It is visible to others, and locked, from this moment.';

-- The Feed fetches every pick for one reveal time.
create index picks_reveal_at_idx on public.picks (reveal_at);

-- Keeps updated_at current whenever a pick changes.
create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger picks_set_updated_at
  before update on public.picks
  for each row execute function public.set_updated_at();

alter table public.picks enable row level security;

-- Reading: your own pick at any time; anyone else's only after its reveal.
create policy "See your own pick, and everyone's after the reveal"
  on public.picks for select
  to authenticated
  using (user_id = (select auth.uid()) or reveal_at <= now());

-- Writing: only your own pick, and only before its reveal. After the reveal
-- it is locked, so it can't be changed, moved or removed.
create policy "Add your own pick before the reveal"
  on public.picks for insert
  to authenticated
  with check (user_id = (select auth.uid()) and reveal_at > now());

create policy "Change your own pick before the reveal"
  on public.picks for update
  to authenticated
  using (user_id = (select auth.uid()) and reveal_at > now())
  with check (user_id = (select auth.uid()) and reveal_at > now());

create policy "Remove your own pick before the reveal"
  on public.picks for delete
  to authenticated
  using (user_id = (select auth.uid()) and reveal_at > now());

-- Logged-out visitors get nothing. Signed-in people go through the rules above.
revoke all on table public.picks from anon, authenticated;
grant select, insert, update, delete on table public.picks to authenticated;
grant all on table public.picks to service_role;


-- Let the Data API see the new tables straight away.
notify pgrst, 'reload schema';
