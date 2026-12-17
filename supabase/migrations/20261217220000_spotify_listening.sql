-- Song suggestions and playlists from people's own Spotify (the
-- spotify-listening feature, December 2026; behind SPOTIFY_OAUTH_ENABLED).
--
-- - spotify_plays: each connected person's plays, saved hourly by the app
--   (POST /api/spotify/plays, asked by the Cron job below), kept 7 days, for
--   the song search's "most played" suggestions. Gone with the connection
--   or the account.
-- - song_choices: where each pick's and Midweek Mix answer's song was chosen
--   from (search, a suggestion or a playlist), for the admin centre. Never on
--   picks or mix_answers themselves: friends read those, and it would show who
--   has connected Spotify.
-- - spotify_play_syncs: one row per run of the play-saving job.
-- - All three are server-only: row-level security on, no policies, no grants
--   for anon or authenticated (the owner included).
-- - Two more timing kinds, spotify-suggestions-server and
--   spotify-playlists-server (detail "user", or the failure's reason), and
--   admin_spotify_lookups() counting them as the actions suggestions and
--   playlists.
-- - admin_song_choices(p_since) and admin_spotify_play_syncs(p_since): admins
--   only, counts per Brisbane date.
-- - purge_old_spotify_plays(): plays older than 7 days and runs older than 90
--   days (secret key and Cron only).
--
-- The kinds are listed in four places that change together:
-- TIMING_KINDS (src/features/analytics/timings.ts), the timings.kind check,
-- record_timings() and private.require_timing_kind().

-- --- Saved plays ---------------------------------------------------------------------------

create table public.spotify_plays (
  user_id uuid not null references public.profiles (id) on delete cascade,
  played_at timestamptz not null,
  spotify_track_id text not null,
  -- The song as search results show it (title, artists, album, small cover,
  -- explicit), so suggestions need no lookup.
  track jsonb not null,
  primary key (user_id, played_at),
  constraint spotify_plays_track_id_length check (char_length(spotify_track_id) between 1 and 64),
  constraint spotify_plays_track_object check (jsonb_typeof(track) = 'object'),
  constraint spotify_plays_track_size check (octet_length(track::text) <= 2048)
);

comment on table public.spotify_plays is
  'Each connected person''s Spotify plays (kept 7 days), for the song search''s suggestions. Server only.';

alter table public.spotify_plays enable row level security;
revoke all on table public.spotify_plays from anon, authenticated;
grant all on table public.spotify_plays to service_role;

-- A person's saved plays go when their Spotify connection does (disconnecting,
-- or Spotify refusing it): they came from that connection.
create function private.forget_spotify_plays()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.spotify_plays where spotify_plays.user_id = old.user_id;
  return old;
end;
$$;

revoke all on function private.forget_spotify_plays() from public, anon, authenticated;

create trigger spotify_connections_forget_plays
  after delete on public.spotify_connections
  for each row execute function private.forget_spotify_plays();

-- --- Where songs were chosen ---------------------------------------------------------------

create table public.song_choices (
  pick_id uuid unique references public.picks (id) on delete cascade,
  mix_answer_id uuid unique references public.mix_answers (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  source text not null,
  -- The Brisbane date it was chosen.
  chosen_on date not null,
  chosen_at timestamptz not null default now(),
  constraint song_choices_one_item check (num_nonnulls(pick_id, mix_answer_id) = 1),
  constraint song_choices_source check (source in ('search', 'suggestion', 'playlist'))
);

comment on table public.song_choices is
  'Where each pick''s and Midweek Mix answer''s song was chosen from (search, suggestion, playlist), for the admin centre. Server only.';

create index song_choices_chosen_at on public.song_choices (chosen_at);

alter table public.song_choices enable row level security;
revoke all on table public.song_choices from anon, authenticated;
grant all on table public.song_choices to service_role;

-- --- The play-saving job's runs --------------------------------------------------------------

create table public.spotify_play_syncs (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null default now(),
  people integer not null check (people >= 0),
  plays_saved integer not null check (plays_saved >= 0),
  expired integer not null default 0 check (expired >= 0),
  quota integer not null default 0 check (quota >= 0),
  rate_limited integer not null default 0 check (rate_limited >= 0),
  errors integer not null default 0 check (errors >= 0)
);

comment on table public.spotify_play_syncs is
  'One row per run of the hourly play-saving job: connections checked, plays saved, failures by reason. Server only.';

create index spotify_play_syncs_ran_at on public.spotify_play_syncs (ran_at);

alter table public.spotify_play_syncs enable row level security;
revoke all on table public.spotify_play_syncs from anon, authenticated;
grant all on table public.spotify_play_syncs to service_role;

-- --- The two new timing kinds ------------------------------------------------------------------

alter table public.timings drop constraint timings_kind_check;
alter table public.timings add constraint timings_kind_check check (kind in (
  'song-search', 'people-search', 'preview-start', 'page-ttfb', 'page-fcp', 'page-lcp',
  'song-search-server', 'people-search-server', 'deezer-preview-server', 'song-lookup-server',
  'spotify-suggestions-server', 'spotify-playlists-server'
));

-- As in 20261217200000_spotify_lookups.sql, with the new kinds.
create or replace function public.record_timings(p_events jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  event jsonb;
  stored integer;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array'
     or jsonb_array_length(p_events) not between 1 and 20 then
    raise exception 'Timings come as a list of 1 to 20 events' using errcode = '22023';
  end if;

  -- One batch at a time per person, so the cap can't be dodged by sending
  -- several at once.
  perform pg_advisory_xact_lock(hashtextextended('record_timings:' || me::text, 0));
  if (select count(*) from public.timings
        where timings.user_id = me and timings.recorded_at > now() - interval '1 hour')
     + jsonb_array_length(p_events) > 200 then
    raise exception 'Too many timings in the last hour' using errcode = '54000';
  end if;

  for event in select value from jsonb_array_elements(p_events) loop
    if jsonb_typeof(event) <> 'object'
       or jsonb_typeof(event -> 'kind') is distinct from 'string'
       or (event ->> 'kind') not in (
         'song-search', 'people-search', 'preview-start', 'page-ttfb', 'page-fcp', 'page-lcp',
         'song-search-server', 'people-search-server', 'deezer-preview-server', 'song-lookup-server',
         'spotify-suggestions-server', 'spotify-playlists-server'
       )
       or jsonb_typeof(event -> 'ms') is distinct from 'number'
       or (event ->> 'ms')::numeric not between 0 and 120000
       or (event ->> 'ms')::numeric <> trunc((event ->> 'ms')::numeric)
       or jsonb_typeof(event -> 'ok') is distinct from 'boolean'
       or not (
         coalesce(jsonb_typeof(event -> 'detail'), 'null') = 'null'
         or (jsonb_typeof(event -> 'detail') = 'string' and (event ->> 'detail') ~ '^[a-z0-9-]{1,32}$')
       )
    then
      raise exception 'Not a valid timing: %', left(event::text, 200) using errcode = '22023';
    end if;
  end loop;

  insert into public.timings (user_id, kind, ms, ok, detail)
    select me,
           value ->> 'kind',
           (value ->> 'ms')::numeric::integer, -- 5.0 is a whole number too
           (value ->> 'ok')::boolean,
           value ->> 'detail'
      from jsonb_array_elements(p_events);
  get diagnostics stored = row_count;
  return stored;
end;
$$;

-- As in 20261217200000_spotify_lookups.sql, with the new kinds.
create or replace function private.require_timing_kind(p_kind text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_kind is null or p_kind not in (
    'song-search', 'people-search', 'preview-start', 'page-ttfb', 'page-fcp', 'page-lcp',
    'song-search-server', 'people-search-server', 'deezer-preview-server', 'song-lookup-server',
    'spotify-suggestions-server', 'spotify-playlists-server'
  ) then
    raise exception 'Not a timing kind: %', left(coalesce(p_kind, 'null'), 40) using errcode = '22023';
  end if;
end;
$$;

revoke all on function private.require_timing_kind(text) from public, anon, authenticated;

-- --- Lookups per day, now with suggestions and playlists ---------------------------------------

-- As in 20261217200000_spotify_lookups.sql, adding the song search's
-- suggestions (spotify-suggestions-server, action "suggestions") and
-- playlists (spotify-playlists-server, action "playlists"). Those are always
-- the person's own Spotify (source "user"), and their detail is "user" on
-- success or the failure's reason alone.
create or replace function public.admin_spotify_lookups(p_since timestamptz)
returns table (day date, action text, source text, outcome text, lookups integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_admin();
  if p_since is null then
    raise exception 'p_since is needed' using errcode = '22023';
  end if;

  return query
    with lookups as (
      select (t.recorded_at at time zone 'Australia/Brisbane')::date as day,
             case t.kind
               when 'song-search-server' then 'search'
               when 'song-lookup-server' then 'save'
               when 'spotify-suggestions-server' then 'suggestions'
               else 'playlists'
             end as action,
             case
               when t.kind in ('spotify-suggestions-server', 'spotify-playlists-server') then 'user'
               when t.detail = 'user' or t.detail like 'user-%' then 'user'
               else 'app'
             end as source,
             case
               when t.ok then 'ok'
               when t.kind in ('spotify-suggestions-server', 'spotify-playlists-server')
                 then case when t.detail in ('expired', 'quota', 'rate-limited', 'error') then t.detail else 'error' end
               when substring(t.detail from '^(?:user|app)-(.+)$') in ('expired', 'quota', 'rate-limited', 'error')
                 then substring(t.detail from '^(?:user|app)-(.+)$')
               else 'error'
             end as outcome
        from public.timings as t
        where t.kind in ('song-search-server', 'song-lookup-server', 'spotify-suggestions-server', 'spotify-playlists-server')
          and t.recorded_at >= p_since
    )
    select lookups.day, lookups.action, lookups.source, lookups.outcome, count(*)::integer
      from lookups
      group by lookups.day, lookups.action, lookups.source, lookups.outcome
      order by lookups.day, lookups.action, lookups.source, lookups.outcome;
end;
$$;

comment on function public.admin_spotify_lookups(timestamptz) is
  'Admins only: song searches, save lookups, and the song search''s suggestions and playlists since a time, counted per Brisbane date, action, source (user or app) and outcome (ok or the failure''s reason).';

-- --- Where songs were chosen, per day ----------------------------------------------------------

-- Admins only. Picks and Midweek Mix answers whose song was chosen at or
-- after p_since, counted per Brisbane date chosen, kind (pick or mix) and
-- source. Counts only: never who, or which song.
create function public.admin_song_choices(p_since timestamptz)
returns table (day date, kind text, source text, choices integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_admin();
  if p_since is null then
    raise exception 'p_since is needed' using errcode = '22023';
  end if;

  return query
    select c.chosen_on,
           case when c.pick_id is not null then 'pick' else 'mix' end,
           c.source,
           count(*)::integer
      from public.song_choices as c
      where c.chosen_at >= p_since
      group by 1, 2, 3
      order by 1, 2, 3;
end;
$$;

comment on function public.admin_song_choices(timestamptz) is
  'Admins only: picks and Midweek Mix answers chosen since a time, counted per Brisbane date, kind (pick or mix) and source (search, suggestion, playlist).';

-- --- The play-saving job, per day ------------------------------------------------------------------

-- Admins only. The job's runs at or after p_since, per Brisbane date: how
-- many runs, the most connections one run checked (people), and the day's
-- totals of plays saved and failures by reason.
create function public.admin_spotify_play_syncs(p_since timestamptz)
returns table (day date, runs integer, people integer, plays_saved integer, expired integer, quota integer, rate_limited integer, errors integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_admin();
  if p_since is null then
    raise exception 'p_since is needed' using errcode = '22023';
  end if;

  return query
    select (s.ran_at at time zone 'Australia/Brisbane')::date,
           count(*)::integer,
           max(s.people)::integer,
           sum(s.plays_saved)::integer,
           sum(s.expired)::integer,
           sum(s.quota)::integer,
           sum(s.rate_limited)::integer,
           sum(s.errors)::integer
      from public.spotify_play_syncs as s
      where s.ran_at >= p_since
      group by 1
      order by 1;
end;
$$;

comment on function public.admin_spotify_play_syncs(timestamptz) is
  'Admins only: the play-saving job''s runs since a time, per Brisbane date (runs, the busiest run''s people, plays saved, failures by reason).';

revoke all on function public.admin_song_choices(timestamptz) from public, anon;
revoke all on function public.admin_spotify_play_syncs(timestamptz) from public, anon;
grant execute on function public.admin_song_choices(timestamptz) to authenticated;
grant execute on function public.admin_spotify_play_syncs(timestamptz) to authenticated;

-- --- Purging ---------------------------------------------------------------------------------------

-- Secret key and Cron only: saved plays older than 7 days (suggestions never
-- look further back) and job runs older than 90 days.
create function public.purge_old_spotify_plays()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  delete from public.spotify_plays where spotify_plays.played_at <= now() - interval '7 days';
  delete from public.spotify_play_syncs where spotify_play_syncs.ran_at <= now() - interval '90 days';
end;
$$;

revoke all on function public.purge_old_spotify_plays() from public, anon, authenticated;
grant execute on function public.purge_old_spotify_plays() to service_role;

-- Daily at 03:15 Brisbane (17:15 UTC).
select cron.schedule('radia-purge-spotify-plays', '15 17 * * *', 'select public.purge_old_spotify_plays()');

-- --- The hourly job ------------------------------------------------------------------------------

-- Asks the app to save everyone's recent plays, with the notifications
-- timer's password and the site's address from Vault. Without them (the test
-- and local projects, until they're set) it does nothing.
create function private.save_spotify_plays()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  site_url text;
  secret text;
begin
  select decrypted_secret into site_url from vault.decrypted_secrets where name = 'radia_site_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'radia_cron_secret';
  if site_url is null or secret is null then
    return;
  end if;
  perform net.http_post(
    url := site_url || '/api/spotify/plays',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;

revoke all on function private.save_spotify_plays() from public, anon, authenticated;

-- Every hour, at 5 past (clear of the notifications timer's quarter hours).
select cron.schedule('radia-save-spotify-plays', '5 * * * *', 'select private.save_spotify_plays()');

-- Let the Data API see the new tables and functions straight away.
notify pgrst, 'reload schema';
