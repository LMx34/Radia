-- Saving the latest revealed week to Spotify (the spotify-save-week feature,
-- December 2026; behind SPOTIFY_OAUTH_ENABLED).
--
-- - spotify_week_playlists: the private playlist Radia made in someone's
--   Spotify for a week, from the Feed (no group) or one group's page, so
--   saving that week again updates it instead of making another. One per
--   person, week and target. Gone with the account, the group or the
--   person's Spotify connection.
-- - spotify_week_saves: one row per successful save (who, which week, the
--   Feed or a group, whether it made or updated a playlist), for the admin
--   centre. Kept when the group goes (group_id set to null).
-- - Both are server-only: row-level security on, no policies, no grants for
--   anon or authenticated (the owner included).
-- - A new timing kind, spotify-save-week-server (detail "user", or the
--   failure's reason), and admin_spotify_lookups() counting it as the action
--   save-week.
-- - admin_spotify_week_saves(p_since): admins only, counts per week.
--
-- The kinds are listed in four places that change together:
-- TIMING_KINDS (src/features/analytics/timings.ts), the timings.kind check,
-- record_timings() and private.require_timing_kind().

-- --- Remembered playlists --------------------------------------------------------------------

create table public.spotify_week_playlists (
  user_id uuid not null references public.profiles (id) on delete cascade,
  reveal_at timestamptz not null,
  -- Null for the Feed's playlist.
  group_id uuid references public.groups (id) on delete cascade,
  playlist_id text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint spotify_week_playlists_one_per_target unique nulls not distinct (user_id, reveal_at, group_id),
  constraint spotify_week_playlists_playlist_id check (playlist_id ~ '^[0-9A-Za-z]{1,64}$')
);

comment on table public.spotify_week_playlists is
  'Server-only. The private Spotify playlist Radia made for someone''s week, from the Feed (group_id null) or one group; reused when they save that week again.';

alter table public.spotify_week_playlists enable row level security;
revoke all on table public.spotify_week_playlists from anon, authenticated;
grant all on table public.spotify_week_playlists to service_role;

-- A person's remembered playlists go when their Spotify connection does
-- (disconnecting, or Spotify refusing it). The playlists stay in Spotify.
create function private.forget_spotify_week_playlists()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.spotify_week_playlists where spotify_week_playlists.user_id = old.user_id;
  return old;
end;
$$;

revoke all on function private.forget_spotify_week_playlists() from public, anon, authenticated;

create trigger spotify_connections_forget_week_playlists
  after delete on public.spotify_connections
  for each row execute function private.forget_spotify_week_playlists();

-- --- The log of saves --------------------------------------------------------------------------

create table public.spotify_week_saves (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  reveal_at timestamptz not null,
  group_id uuid references public.groups (id) on delete set null,
  target text not null,
  created boolean not null,
  saved_at timestamptz not null default now(),
  constraint spotify_week_saves_target check (target in ('feed', 'group')),
  constraint spotify_week_saves_feed_has_no_group check (target = 'group' or group_id is null)
);

create index spotify_week_saves_reveal_at on public.spotify_week_saves (reveal_at);

comment on table public.spotify_week_saves is
  'Server-only. One row per successful save of a week to Spotify, for the admin centre''s counts.';

alter table public.spotify_week_saves enable row level security;
revoke all on table public.spotify_week_saves from anon, authenticated;
grant all on table public.spotify_week_saves to service_role;

-- --- The new timing kind -------------------------------------------------------------------------

alter table public.timings drop constraint timings_kind_check;
alter table public.timings add constraint timings_kind_check check (kind in (
  'song-search', 'people-search', 'preview-start', 'page-ttfb', 'page-fcp', 'page-lcp',
  'song-search-server', 'people-search-server', 'deezer-preview-server', 'song-lookup-server',
  'spotify-suggestions-server', 'spotify-playlists-server', 'spotify-save-week-server'
));

-- As in 20261217220000_spotify_listening.sql, with the new kind.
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
         'spotify-suggestions-server', 'spotify-playlists-server', 'spotify-save-week-server'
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

-- As in 20261217220000_spotify_listening.sql, with the new kind.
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
    'spotify-suggestions-server', 'spotify-playlists-server', 'spotify-save-week-server'
  ) then
    raise exception 'Not a timing kind: %', left(coalesce(p_kind, 'null'), 40) using errcode = '22023';
  end if;
end;
$$;

revoke all on function private.require_timing_kind(text) from public, anon, authenticated;

-- --- Lookups per day, now with saving weeks ---------------------------------------------------------

-- As in 20261217220000_spotify_listening.sql, adding saving a week to Spotify
-- (spotify-save-week-server, action "save-week"): always the person's own
-- Spotify (source "user"), its detail "user" on success or the failure's
-- reason alone.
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
               when 'spotify-playlists-server' then 'playlists'
               else 'save-week'
             end as action,
             case
               when t.kind in ('spotify-suggestions-server', 'spotify-playlists-server', 'spotify-save-week-server') then 'user'
               when t.detail = 'user' or t.detail like 'user-%' then 'user'
               else 'app'
             end as source,
             case
               when t.ok then 'ok'
               when t.kind in ('spotify-suggestions-server', 'spotify-playlists-server', 'spotify-save-week-server')
                 then case when t.detail in ('expired', 'quota', 'rate-limited', 'error') then t.detail else 'error' end
               when substring(t.detail from '^(?:user|app)-(.+)$') in ('expired', 'quota', 'rate-limited', 'error')
                 then substring(t.detail from '^(?:user|app)-(.+)$')
               else 'error'
             end as outcome
        from public.timings as t
        where t.kind in (
                'song-search-server', 'song-lookup-server', 'spotify-suggestions-server',
                'spotify-playlists-server', 'spotify-save-week-server'
              )
          and t.recorded_at >= p_since
    )
    select lookups.day, lookups.action, lookups.source, lookups.outcome, count(*)::integer
      from lookups
      group by lookups.day, lookups.action, lookups.source, lookups.outcome
      order by lookups.day, lookups.action, lookups.source, lookups.outcome;
end;
$$;

comment on function public.admin_spotify_lookups(timestamptz) is
  'Admins only: song searches, save lookups, the song search''s suggestions and playlists, and saving weeks to Spotify since a time, counted per Brisbane date, action, source (user or app) and outcome (ok or the failure''s reason).';

-- --- Saved weeks, per week ----------------------------------------------------------------------------

-- Admins only. One row per week (reveal_at at or after p_since) with saves:
-- playlists made and updated from the Feed and from groups, how many
-- different people saved, and the most connections one run of the
-- play-saving job checked between that reveal and the next (null with no
-- runs then), for the completion rate. Counts only: never who.
create function public.admin_spotify_week_saves(p_since timestamptz)
returns table (
  reveal_at timestamptz,
  feed_created integer,
  feed_updated integer,
  group_created integer,
  group_updated integer,
  savers integer,
  connected integer
)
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
    with weeks as (
      select s.reveal_at,
             (count(*) filter (where s.target = 'feed' and s.created))::integer as feed_created,
             (count(*) filter (where s.target = 'feed' and not s.created))::integer as feed_updated,
             (count(*) filter (where s.target = 'group' and s.created))::integer as group_created,
             (count(*) filter (where s.target = 'group' and not s.created))::integer as group_updated,
             (count(distinct s.user_id))::integer as savers
        from public.spotify_week_saves as s
        where s.reveal_at >= p_since
        group by s.reveal_at
    )
    select w.reveal_at, w.feed_created, w.feed_updated, w.group_created, w.group_updated, w.savers,
           (select max(r.people)::integer
              from public.spotify_play_syncs as r
              where r.ran_at >= w.reveal_at and r.ran_at < w.reveal_at + interval '7 days')
      from weeks as w
      order by w.reveal_at;
end;
$$;

comment on function public.admin_spotify_week_saves(timestamptz) is
  'Admins only: per week since a time, playlists made and updated from the Feed and from groups, how many people saved, and the most connections the play-saving job checked in one run that week.';

revoke all on function public.admin_spotify_week_saves(timestamptz) from public, anon;
grant execute on function public.admin_spotify_week_saves(timestamptz) to authenticated;
