-- The Performance page's song searches "By source" (the spotify-search
-- feature): for the two song-lookup kinds, a timing with no detail was
-- recorded before lookups could use people's own Spotify, so it was Radia's
-- keys. admin_timing_breakdown now counts it as "app" for those kinds, so each
-- source's successful timings are one row and its percentiles cover all of
-- them (old and new together), not only the bigger group. Every other kind is
-- unchanged: a missing detail is still its own row.

create or replace function public.admin_timing_breakdown(p_kind text, p_since timestamptz)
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
    with t as (
      select case
               when timings.kind in ('song-search-server', 'song-lookup-server') then coalesce(timings.detail, 'app')
               else timings.detail
             end as detail,
             timings.ok,
             timings.ms
        from public.timings
        where timings.kind = p_kind and timings.recorded_at >= p_since
    )
    select t.detail,
           (count(*) filter (where t.ok))::integer,
           (count(*) filter (where not t.ok))::integer,
           round((percentile_cont(0.50) within group (order by t.ms) filter (where t.ok))::numeric)::integer,
           round((percentile_cont(0.90) within group (order by t.ms) filter (where t.ok))::numeric)::integer,
           round((percentile_cont(0.95) within group (order by t.ms) filter (where t.ok))::numeric)::integer,
           round((percentile_cont(0.99) within group (order by t.ms) filter (where t.ok))::numeric)::integer
      from t
      group by t.detail
      order by 2 desc, t.detail asc nulls last;
end;
$$;

comment on function public.admin_timing_breakdown(text, timestamptz) is
  'Admins only: one kind''s timings since a time, per detail (page, provider or source; null is its own row, except for the song-lookup kinds, where it counts as app).';

notify pgrst, 'reload schema';
