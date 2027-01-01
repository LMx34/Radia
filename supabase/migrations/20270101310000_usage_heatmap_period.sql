-- The usage heatmap's period, worked out on the stored columns.
--
-- admin_usage_heatmap() (20270101300000_usage_heatmap.sql) turned every time
-- into Brisbane's before keeping the period's. Keeping the period's first:
-- - reads only the period's hours, rather than the whole history;
-- - never converts a pick's time outside it. People can set created_at on their
--   own pick through the API, and one at the very end of what Postgres can hold
--   would have made the conversion, and so the whole heatmap, fail.
-- It gives the same figures as before, and its grants stay as they are.

create or replace function public.admin_usage_heatmap(p_from date, p_to date)
returns table (weekday integer, hour integer, visitors integer, pickers integer, mix_answerers integer, visits_since date)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  -- The period as moments: from the start of p_from (null for no start) to
  -- just before the end of p_to, in Brisbane.
  starts timestamptz := p_from::timestamp at time zone 'Australia/Brisbane';
  ends timestamptz := (p_to + 1)::timestamp at time zone 'Australia/Brisbane';
begin
  perform private.require_admin();
  if p_to is null then
    raise exception 'An end date is needed' using errcode = '22023';
  end if;
  if p_from > p_to then
    raise exception 'The range must run forwards' using errcode = '22023';
  end if;

  return query
    with happened as (
      select 'visit' as kind, visit.user_id, visit.day + make_interval(hours => visit.hour::integer) as at
        from public.activity_hours as visit
        where visit.day <= p_to and (p_from is null or visit.day >= p_from)
      union all
      -- When each pick was first saved. Never one that's still to be revealed.
      select 'pick', pick.user_id, pick.created_at at time zone 'Australia/Brisbane'
        from public.picks as pick
        where pick.reveal_at <= now()
          and pick.created_at < ends and (starts is null or pick.created_at >= starts)
      union all
      select 'mix', answer.user_id, answer.created_at at time zone 'Australia/Brisbane'
        from public.mix_answers as answer
        where answer.created_at < ends and (starts is null or answer.created_at >= starts)
    ),
    counts as (
      select extract(isodow from happened.at)::integer as on_weekday,
             extract(hour from happened.at)::integer as at_hour,
             count(distinct happened.user_id) filter (where happened.kind = 'visit') as visited,
             count(distinct happened.user_id) filter (where happened.kind = 'pick') as picked,
             count(distinct happened.user_id) filter (where happened.kind = 'mix') as answered
        from happened
        group by 1, 2
    )
    select weekdays.n,
           hours.n,
           coalesce(counts.visited, 0)::integer,
           coalesce(counts.picked, 0)::integer,
           coalesce(counts.answered, 0)::integer,
           (select min(activity_hours.day) from public.activity_hours)
      from generate_series(1, 7) as weekdays (n)
      cross join generate_series(0, 23) as hours (n)
      left join counts on counts.on_weekday = weekdays.n and counts.at_hour = hours.n
      order by weekdays.n, hours.n;
end;
$$;
