-- Song lookups through people's own Spotify connection (the spotify-search
-- feature, December 2026; behind SPOTIFY_OAUTH_ENABLED).
--
-- - A tenth timing kind, song-lookup-server: the song lookup when a pick or
--   Midweek Mix answer is saved (src/features/spotify/lookups.ts).
--   song-search-server and song-lookup-server timings carry a detail naming
--   the source ("user" for the person's own token, "app" for Radia's keys)
--   and, on failure, why: "<source>-<reason>", the reason being expired,
--   quota, rate-limited or error.
-- - admin_spotify_lookups(p_since): those timings counted per Brisbane date,
--   action, source and outcome, for the admin centre's Performance page.
-- - admin_spotify_connections(): how many accounts have a Spotify connection,
--   for the Overview. A total only, never who: an admin-only exception to
--   "whether someone has connected is visible to nobody but the server".
--
-- The kinds are listed in four places that change together:
-- TIMING_KINDS (src/features/analytics/timings.ts), the timings.kind check,
-- record_timings() and private.require_timing_kind().

-- --- The new kind ------------------------------------------------------------------------

alter table public.timings drop constraint timings_kind_check;
alter table public.timings add constraint timings_kind_check check (kind in (
  'song-search', 'people-search', 'preview-start', 'page-ttfb', 'page-fcp', 'page-lcp',
  'song-search-server', 'people-search-server', 'deezer-preview-server', 'song-lookup-server'
));

-- As in 20261207000000_admin_centre_overview.sql, with the new kind.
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
         'song-search-server', 'people-search-server', 'deezer-preview-server', 'song-lookup-server'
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

-- As in 20261207100000_admin_centre_performance.sql, with the new kind.
create or replace function private.require_timing_kind(p_kind text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_kind is null or p_kind not in (
    'song-search', 'people-search', 'preview-start', 'page-ttfb', 'page-fcp', 'page-lcp',
    'song-search-server', 'people-search-server', 'deezer-preview-server', 'song-lookup-server'
  ) then
    raise exception 'Not a timing kind: %', left(coalesce(p_kind, 'null'), 40) using errcode = '22023';
  end if;
end;
$$;

revoke all on function private.require_timing_kind(text) from public, anon, authenticated;

-- --- Lookups per day, source and outcome ----------------------------------------------------

-- Admins only. Song searches (song-search-server, action "search") and save
-- lookups (song-lookup-server, action "save") recorded at or after p_since,
-- counted per Brisbane date, action, source and outcome:
-- - source: "user" for a detail of "user" or "user-…", otherwise "app" (a
--   timing with no detail was recorded before people's own Spotify was used,
--   so it was Radia's keys);
-- - outcome: "ok" for a successful timing; for a failed one, the reason after
--   the source (expired, quota, rate-limited, error), or "error" when the
--   detail is missing or isn't one of those.
-- Counts only: never whose timings they were.
create function public.admin_spotify_lookups(p_since timestamptz)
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
             case t.kind when 'song-search-server' then 'search' else 'save' end as action,
             case when t.detail = 'user' or t.detail like 'user-%' then 'user' else 'app' end as source,
             case
               when t.ok then 'ok'
               when substring(t.detail from '^(?:user|app)-(.+)$') in ('expired', 'quota', 'rate-limited', 'error')
                 then substring(t.detail from '^(?:user|app)-(.+)$')
               else 'error'
             end as outcome
        from public.timings as t
        where t.kind in ('song-search-server', 'song-lookup-server')
          and t.recorded_at >= p_since
    )
    select lookups.day, lookups.action, lookups.source, lookups.outcome, count(*)::integer
      from lookups
      group by lookups.day, lookups.action, lookups.source, lookups.outcome
      order by lookups.day, lookups.action, lookups.source, lookups.outcome;
end;
$$;

comment on function public.admin_spotify_lookups(timestamptz) is
  'Admins only: song searches and save lookups since a time, counted per Brisbane date, action, source (user or app) and outcome (ok or the failure''s reason).';

-- --- Connected accounts ------------------------------------------------------------------------

-- Admins only: how many accounts have a Spotify connection. Never who.
create function public.admin_spotify_connections()
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return (select count(*)::integer from public.spotify_connections);
end;
$$;

comment on function public.admin_spotify_connections() is
  'Admins only: the number of accounts with a Spotify connection (a total, never who).';

revoke all on function public.admin_spotify_lookups(timestamptz) from public, anon;
revoke all on function public.admin_spotify_connections() from public, anon;
grant execute on function public.admin_spotify_lookups(timestamptz) to authenticated;
grant execute on function public.admin_spotify_connections() to authenticated;

-- Let the Data API see the new functions straight away.
notify pgrst, 'reload schema';
