-- The admin centre's churn card (Overview). Counts only, never who or what.
--
-- As of a revealed week R0 (with R1, R2 and R3 the reveals 7, 14 and 21 days
-- before it; Brisbane has no daylight saving), among people with a pick at or
-- before R0:
--   active     picked at R0 or R1;
--   at_risk    missed R0 and R1, picked at R2;
--   churned    missed R0, R1 and R2;
--   came_back  picked at R0, missed R1, R2 and R3, and picked before R3;
--   watchers   churned, but opened Radia on one of the 21 Brisbane days
--              ending on R0's date.
-- Picks after R0 never count, and an upcoming reveal is refused, so this can
-- never show who's locked in.
create function public.admin_churn(p_reveal_at timestamptz)
returns table (
  ever_picked integer,
  active integer,
  at_risk integer,
  churned integer,
  came_back integer,
  watchers integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  reveal_1 timestamptz := p_reveal_at - interval '7 days';
  reveal_2 timestamptz := p_reveal_at - interval '14 days';
  reveal_3 timestamptz := p_reveal_at - interval '21 days';
  first_day date := (p_reveal_at - interval '21 days') at time zone 'Australia/Brisbane';
  last_day date := p_reveal_at at time zone 'Australia/Brisbane';
begin
  perform private.require_admin();
  if p_reveal_at is null or p_reveal_at > now() then
    raise exception 'Churn is only worked out for a reveal that has happened'
      using errcode = '22023';
  end if;
  return query
    with people as (
      select pick.user_id as person,
             bool_or(pick.reveal_at = p_reveal_at) as at_0,
             bool_or(pick.reveal_at = reveal_1) as at_1,
             bool_or(pick.reveal_at = reveal_2) as at_2,
             bool_or(pick.reveal_at = reveal_3) as at_3,
             bool_or(pick.reveal_at < reveal_3) as before_3
        from public.picks as pick
        where pick.reveal_at <= p_reveal_at
        group by pick.user_id
    )
    select count(*)::integer,
           (count(*) filter (where at_0 or at_1))::integer,
           (count(*) filter (where not at_0 and not at_1 and at_2))::integer,
           (count(*) filter (where not (at_0 or at_1 or at_2)))::integer,
           (count(*) filter (where at_0 and not (at_1 or at_2 or at_3) and before_3))::integer,
           (count(*) filter (where not (at_0 or at_1 or at_2) and exists (
             select 1 from public.activity_days as visit
              where visit.user_id = people.person
                and visit.day > first_day
                and visit.day <= last_day
           )))::integer
      from people;
end;
$$;

comment on function public.admin_churn(timestamptz) is
  'Admins only: active, at-risk, churned, came-back and still-visiting counts as of a revealed week. Counts only, never who or what.';
revoke all on function public.admin_churn(timestamptz) from public, anon;
grant execute on function public.admin_churn(timestamptz) to authenticated;
