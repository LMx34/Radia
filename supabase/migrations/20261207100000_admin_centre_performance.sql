-- The admin centre, part 3: the figures behind the Performance page, and two
-- fixes from part 2's review: percentiles round half up (100 and 101 give a
-- p50 of 101, not 100), and admin_daily_activity with no start date goes back
-- at most 999 days, so it always fits the Data API's 1 000-row answers.

-- --- Fixes -------------------------------------------------------------------------

create or replace function public.admin_daily_activity(p_from date, p_to date)
returns table (day date, active_users integer, visits integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  first_day date := p_from;
begin
  perform private.require_admin();
  if p_to is null then
    raise exception 'An end date is needed' using errcode = '22023';
  end if;
  if first_day is null then
    -- The earliest recorded day, but at most 999 days back, so the answer
    -- fits the Data API's 1 000 rows and always includes the newest days.
    select greatest(coalesce(least(min(activity_days.day), p_to), p_to), p_to - 999)
      into first_day from public.activity_days;
  end if;
  if p_to < first_day or p_to - first_day > 3660 then
    raise exception 'The range must run forwards, over at most 3660 days' using errcode = '22023';
  end if;

  return query
    select dates.day::date,
           count(activity_days.user_id)::integer,
           coalesce(sum(activity_days.visits), 0)::integer
      from generate_series(first_day, p_to, interval '1 day') as dates (day)
      left join public.activity_days on activity_days.day = dates.day::date
      group by dates.day
      order by dates.day;
end;
$$;

create or replace function public.admin_timing_summary(p_since timestamptz)
returns table (kind text, samples integer, failures integer, p50 integer, p90 integer, p95 integer, p99 integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_admin();
  return query
    select timings.kind,
           (count(*) filter (where timings.ok))::integer,
           (count(*) filter (where not timings.ok))::integer,
           round((percentile_cont(0.50) within group (order by timings.ms) filter (where timings.ok))::numeric)::integer,
           round((percentile_cont(0.90) within group (order by timings.ms) filter (where timings.ok))::numeric)::integer,
           round((percentile_cont(0.95) within group (order by timings.ms) filter (where timings.ok))::numeric)::integer,
           round((percentile_cont(0.99) within group (order by timings.ms) filter (where timings.ok))::numeric)::integer
      from public.timings
      where timings.recorded_at >= p_since
      group by timings.kind
      order by timings.kind;
end;
$$;

-- --- Is this a timing kind? ----------------------------------------------------------
-- The same nine kinds as TIMING_KINDS (src/features/analytics/timings.ts), the
-- timings.kind check and record_timings(): change them all together.

create function private.require_timing_kind(p_kind text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_kind is null or p_kind not in (
    'song-search', 'people-search', 'preview-start', 'page-ttfb', 'page-fcp', 'page-lcp',
    'song-search-server', 'people-search-server', 'deezer-preview-server'
  ) then
    raise exception 'Not a timing kind: %', left(coalesce(p_kind, 'null'), 40) using errcode = '22023';
  end if;
end;
$$;

revoke all on function private.require_timing_kind(text) from public, anon, authenticated;

-- --- Timings per day ------------------------------------------------------------------

-- One row per Brisbane date from p_from to p_to (at most 366): that kind's
-- successful samples, failures and rounded p50/p90/p95/p99 (null when there
-- were no successful timings). Empty days are included.
create function public.admin_timing_daily(p_kind text, p_from date, p_to date)
returns table (day date, samples integer, failures integer, p50 integer, p90 integer, p95 integer, p99 integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_admin();
  perform private.require_timing_kind(p_kind);
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    raise exception 'The range must run forwards, over at most 366 days' using errcode = '22023';
  end if;

  return query
    select dates.day::date,
           (count(t.id) filter (where t.ok))::integer,
           (count(t.id) filter (where not t.ok))::integer,
           round((percentile_cont(0.50) within group (order by t.ms) filter (where t.ok))::numeric)::integer,
           round((percentile_cont(0.90) within group (order by t.ms) filter (where t.ok))::numeric)::integer,
           round((percentile_cont(0.95) within group (order by t.ms) filter (where t.ok))::numeric)::integer,
           round((percentile_cont(0.99) within group (order by t.ms) filter (where t.ok))::numeric)::integer
      from generate_series(p_from, p_to, interval '1 day') as dates (day)
      left join public.timings as t
        on t.kind = p_kind
       and t.recorded_at >= (dates.day::date::timestamp at time zone 'Australia/Brisbane')
       and t.recorded_at < ((dates.day::date + 1)::timestamp at time zone 'Australia/Brisbane')
      group by dates.day
      order by dates.day;
end;
$$;

comment on function public.admin_timing_daily(text, date, date) is
  'Admins only: one kind''s timings per Brisbane date (samples, failures, rounded p50/p90/p95/p99), empty days included.';

-- --- Timings by detail (page or provider) --------------------------------------------------

create function public.admin_timing_breakdown(p_kind text, p_since timestamptz)
returns table (detail text, samples integer, failures integer, p50 integer, p90 integer, p95 integer, p99 integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_admin();
  perform private.require_timing_kind(p_kind);

  return query
    select t.detail,
           (count(*) filter (where t.ok))::integer,
           (count(*) filter (where not t.ok))::integer,
           round((percentile_cont(0.50) within group (order by t.ms) filter (where t.ok))::numeric)::integer,
           round((percentile_cont(0.90) within group (order by t.ms) filter (where t.ok))::numeric)::integer,
           round((percentile_cont(0.95) within group (order by t.ms) filter (where t.ok))::numeric)::integer,
           round((percentile_cont(0.99) within group (order by t.ms) filter (where t.ok))::numeric)::integer
      from public.timings as t
      where t.kind = p_kind and t.recorded_at >= p_since
      group by t.detail
      order by 2 desc, t.detail asc nulls last;
end;
$$;

comment on function public.admin_timing_breakdown(text, timestamptz) is
  'Admins only: one kind''s timings since a time, per detail (page or provider; null is its own row).';

revoke all on function public.admin_timing_daily(text, date, date) from public, anon;
revoke all on function public.admin_timing_breakdown(text, timestamptz) from public, anon;
grant execute on function public.admin_timing_daily(text, date, date) to authenticated;
grant execute on function public.admin_timing_breakdown(text, timestamptz) to authenticated;

-- Let the Data API see the new functions straight away.
notify pgrst, 'reload schema';
