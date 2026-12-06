-- The admin centre, part 1: who's an admin, and the data its dashboards read.
--
-- - admins: the accounts that may open /admin. Managed only with the secret
--   key (Supabase's Table Editor), like app_settings.
-- - activity_days: one row per person per Brisbane date, with how many visits
--   they made and when they were last seen. A visit is using the app after 30
--   minutes or more away. Kept for good (it's small): it feeds daily active
--   users, "last seen" and visit counts.
-- - timings: how long searches, previews and page loads took, from the
--   browser and the server. Kept 90 days (purge_old_timings(), nightly).
--
-- Nobody reads these tables through the API, their own rows included: they're
-- written only through record_visit() and record_timings(), which act for the
-- caller alone, and read only by the admin-only functions of later parts.
-- Nothing stored holds songs, search text, names or email addresses.

-- --- Admin accounts --------------------------------------------------------

create table public.admins (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  added_at timestamptz not null default now()
);

comment on table public.admins is
  'Accounts that may open the admin centre (/admin). Managed only with the secret key, e.g. in the Table Editor.';

alter table public.admins enable row level security;
revoke all on table public.admins from anon, authenticated;
grant all on table public.admins to service_role;

-- Whether the caller is an admin. False for anyone else, logged out included.
create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admins where admins.user_id = (select auth.uid())
  );
$$;

comment on function public.is_admin() is
  'True when the caller''s account is in admins; false otherwise (logged out included).';

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated, service_role;

-- --- Visits ----------------------------------------------------------------

create table public.activity_days (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null, -- the date in Australia/Brisbane
  visits integer not null default 0 check (visits >= 0),
  last_seen_at timestamptz not null default now(),
  primary key (user_id, day)
);

comment on table public.activity_days is
  'One row per person per Brisbane date they used the app: visits started that day (30+ minutes away starts a new one) and when they were last seen. Written only by record_visit().';

create index activity_days_day_idx on public.activity_days (day);

alter table public.activity_days enable row level security;
revoke all on table public.activity_days from anon, authenticated;
grant all on table public.activity_days to service_role;

-- The open app says it's in use (POST /api/activity, at most every 5 minutes).
-- Less than 30 minutes since the caller was last seen continues the same
-- visit; otherwise it's a new one. Either way today's row (Brisbane's date)
-- is marked as seen now, so activity running past midnight still counts the
-- person as active on the new day.
create function public.record_visit()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  seen_now timestamptz := now();
  today date := (now() at time zone 'Australia/Brisbane')::date;
  last_seen timestamptz;
  new_visit integer;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  -- One at a time per person, so two tabs opening together count once.
  perform pg_advisory_xact_lock(hashtextextended('record_visit:' || me::text, 0));

  select max(activity_days.last_seen_at) into last_seen
    from public.activity_days
    where activity_days.user_id = me;
  new_visit := case
    when last_seen is null or last_seen <= seen_now - interval '30 minutes' then 1
    else 0
  end;

  insert into public.activity_days as days (user_id, day, visits, last_seen_at)
    values (me, today, new_visit, seen_now)
    on conflict (user_id, day) do update
      set visits = days.visits + excluded.visits,
          last_seen_at = greatest(days.last_seen_at, excluded.last_seen_at);
end;
$$;

comment on function public.record_visit() is
  'Records that the caller is using the app: a new visit after 30+ minutes away, otherwise the same one. Acts on the caller''s own activity_days only.';

revoke all on function public.record_visit() from public, anon;
grant execute on function public.record_visit() to authenticated;

-- --- Timings -----------------------------------------------------------------

create table public.timings (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in (
    'song-search', 'people-search', 'preview-start', 'page-ttfb', 'page-fcp', 'page-lcp',
    'song-search-server', 'people-search-server', 'deezer-preview-server'
  )),
  ms integer not null check (ms between 0 and 120000),
  ok boolean not null,
  detail text check (detail ~ '^[a-z0-9-]{1,32}$'),
  recorded_at timestamptz not null default now()
);

comment on table public.timings is
  'How long searches, previews and page loads took (src/features/analytics/timings.ts). Written only by record_timings(); kept 90 days.';

create index timings_kind_recorded_at_idx on public.timings (kind, recorded_at);
create index timings_recorded_at_idx on public.timings (recorded_at);
create index timings_user_id_idx on public.timings (user_id);

alter table public.timings enable row level security;
revoke all on table public.timings from anon, authenticated;
grant all on table public.timings to service_role;

-- Stores a batch of 1 to 20 timings for the caller, and returns how many.
-- Each event is { kind, ms, ok, detail? }; anything else in an event (such as
-- a user_id) is ignored. One bad event refuses the whole batch.
create function public.record_timings(p_events jsonb)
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

  for event in select value from jsonb_array_elements(p_events) loop
    if jsonb_typeof(event) <> 'object'
       or jsonb_typeof(event -> 'kind') is distinct from 'string'
       or (event ->> 'kind') not in (
         'song-search', 'people-search', 'preview-start', 'page-ttfb', 'page-fcp', 'page-lcp',
         'song-search-server', 'people-search-server', 'deezer-preview-server'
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

comment on function public.record_timings(jsonb) is
  'Stores 1 to 20 timings ({kind, ms, ok, detail?}) for the caller and returns how many. One bad event refuses the batch.';

revoke all on function public.record_timings(jsonb) from public, anon;
grant execute on function public.record_timings(jsonb) to authenticated;

-- --- Keeping timings 90 days -----------------------------------------------------

create function public.purge_old_timings()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from public.timings where timings.recorded_at < now() - interval '90 days';
  get diagnostics removed = row_count;
  return removed;
end;
$$;

comment on function public.purge_old_timings() is
  'Deletes timings over 90 days old and returns how many. Secret key (and Cron) only. Never touches activity_days.';

revoke all on function public.purge_old_timings() from public, anon, authenticated;
grant execute on function public.purge_old_timings() to service_role;

-- Every night at 3:30am Brisbane (17:30 UTC; Cron runs in UTC).
select cron.schedule('radia-purge-timings', '30 17 * * *', 'select public.purge_old_timings()');

-- Let the Data API see the new tables and functions straight away.
notify pgrst, 'reload schema';
