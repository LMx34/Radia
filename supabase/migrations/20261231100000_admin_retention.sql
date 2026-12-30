-- Retention on the admin centre's Overview: whether people keep picking,
-- whether new accounts pick in their first reveal, and whether pickers open
-- the reveal.
--
-- - reveal_opens: when each picker's Feed first showed a reveal's picks. One
--   row per person per reveal, only for reveals they picked for. Nobody reads
--   or writes it through the API; only record_reveal_open() (for the caller)
--   and the admin functions below do.
-- - app_settings.reveal_tracking_started_at: when this tracking began (the
--   moment this migration was applied). Earlier reveals have no open rate.
-- - admin_retention_weeks() and admin_cohorts(): admins only, counts and dates
--   only, and only for reveals that have happened, so they never show who, or
--   how many, are locked in.

create table public.reveal_opens (
  user_id uuid not null references public.profiles (id) on delete cascade,
  reveal_at timestamptz not null,
  opened_at timestamptz not null default now(),
  primary key (user_id, reveal_at)
);

comment on table public.reveal_opens is
  'When each picker''s Feed first showed a reveal''s picks. Only for reveals they picked for. Written only by record_reveal_open().';

create index reveal_opens_reveal_at_idx on public.reveal_opens (reveal_at);

alter table public.reveal_opens enable row level security;
revoke all on table public.reveal_opens from anon, authenticated;
grant all on table public.reveal_opens to service_role;

alter table public.app_settings
  add column reveal_tracking_started_at timestamptz default now();

comment on column public.app_settings.reveal_tracking_started_at is
  'When opening the reveal began to be recorded. Earlier reveals are left out of the admin centre''s reveal open rate.';

-- --- Recording -------------------------------------------------------------------

-- The Feed showed a reveal's picks (POST /api/reveal-opens). Keeps the
-- caller's first open of a reveal that has happened and that they picked for;
-- anything else is ignored.
create function public.record_reveal_open(p_reveal_at timestamptz)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  insert into public.reveal_opens (user_id, reveal_at)
    select pick.user_id, pick.reveal_at
      from public.picks as pick
      where pick.user_id = me
        and pick.reveal_at = p_reveal_at
        and pick.reveal_at <= now()
    on conflict (user_id, reveal_at) do nothing;
end;
$$;

comment on function public.record_reveal_open(timestamptz) is
  'Records the caller''s first open of a reveal that has happened and that they picked for. Ignores any other.';

revoke all on function public.record_reveal_open(timestamptz) from public, anon;
grant execute on function public.record_reveal_open(timestamptz) to authenticated;

-- --- The figures -------------------------------------------------------------------

-- Admins only, reveals that have happened only, 1 to 26 weeks.
create function private.require_revealed_weeks(p_latest timestamptz, p_weeks integer)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if p_latest is null or p_latest > now() then
    raise exception 'Retention is only worked out for reveals that have happened' using errcode = '22023';
  end if;
  if p_weeks is null or p_weeks not between 1 and 26 then
    raise exception 'Ask for 1 to 26 weeks' using errcode = '22023';
  end if;
end;
$$;

revoke all on function private.require_revealed_weeks(timestamptz, integer) from public, anon, authenticated;

-- One row per reveal, oldest first, for the p_weeks reveals ending at
-- p_latest (7 days apart; Brisbane has no daylight saving):
--   picked           picked for it;
--   previous_picked  picked for the reveal before;
--   picked_again     picked for both;
--   new_accounts     accounts whose first reveal it was (created in the 7
--                    days up to and including it);
--   new_picked       those of them who picked for it;
--   opened           its pickers who opened it within 24 hours, or null if
--                    it came before tracking began or is under 24 hours old.
create function public.admin_retention_weeks(p_latest timestamptz, p_weeks integer)
returns table (
  reveal_at timestamptz,
  picked integer,
  previous_picked integer,
  picked_again integer,
  new_accounts integer,
  new_picked integer,
  opened integer,
  tracked_since timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  started timestamptz;
begin
  perform private.require_revealed_weeks(p_latest, p_weeks);
  select settings.reveal_tracking_started_at into started from public.app_settings as settings limit 1;

  return query
    with weeks as (
      select p_latest - back * interval '7 days' as this_reveal,
             p_latest - (back + 1) * interval '7 days' as last_reveal
        from generate_series(0, p_weeks - 1) as back
    )
    select weeks.this_reveal,
           pickers.picked,
           (select count(*) from public.picks as pick where pick.reveal_at = weeks.last_reveal)::integer,
           pickers.picked_again,
           joiners.accounts,
           joiners.picked,
           case
             when started is null or weeks.this_reveal < started or now() < weeks.this_reveal + interval '24 hours' then null
             else pickers.opened
           end,
           started
      from weeks
      cross join lateral (
        select count(*)::integer as picked,
               (count(*) filter (where exists (
                 select 1 from public.picks as earlier
                  where earlier.user_id = pick.user_id and earlier.reveal_at = weeks.last_reveal
               )))::integer as picked_again,
               (count(*) filter (where exists (
                 select 1 from public.reveal_opens as seen
                  where seen.user_id = pick.user_id
                    and seen.reveal_at = weeks.this_reveal
                    and seen.opened_at <= weeks.this_reveal + interval '24 hours'
               )))::integer as opened
          from public.picks as pick
          where pick.reveal_at = weeks.this_reveal
      ) as pickers
      cross join lateral (
        select count(*)::integer as accounts,
               count(pick.id)::integer as picked
          from public.profiles as person
          left join public.picks as pick
            on pick.user_id = person.id and pick.reveal_at = weeks.this_reveal
          where person.created_at > weeks.last_reveal
            and person.created_at <= weeks.this_reveal
      ) as joiners
      order by weeks.this_reveal;
end;
$$;

comment on function public.admin_retention_weeks(timestamptz, integer) is
  'Admins only: per revealed week, who picked, picked again, joined, picked first time and opened the reveal within 24 hours. Counts only, never who or what.';

-- One row per join week (named by its first reveal, as above) per revealed
-- week since, week 1 being that first reveal: how many accounts joined, and
-- how many of them picked that week. Covers the p_weeks join weeks ending at
-- p_latest, without those nobody joined in (at most 351 rows).
create function public.admin_cohorts(p_latest timestamptz, p_weeks integer)
returns table (first_reveal_at timestamptz, week integer, accounts integer, picked integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_revealed_weeks(p_latest, p_weeks);
  return query
    with reveals as (
      select back, p_latest - back * interval '7 days' as happened_at
        from generate_series(0, p_weeks - 1) as back
    ),
    members as (
      select reveals.back, reveals.happened_at as first_reveal, person.id as person
        from reveals
        join public.profiles as person
          on person.created_at > reveals.happened_at - interval '7 days'
         and person.created_at <= reveals.happened_at
    )
    select members.first_reveal,
           members.back - reveals.back + 1,
           count(*)::integer,
           count(pick.id)::integer
      from members
      join reveals on reveals.back <= members.back
      left join public.picks as pick
        on pick.user_id = members.person and pick.reveal_at = reveals.happened_at
      group by members.first_reveal, members.back, reveals.back
      order by members.first_reveal, reveals.back desc;
end;
$$;

comment on function public.admin_cohorts(timestamptz, integer) is
  'Admins only: per join week and revealed week since, the accounts that joined and how many picked. Counts only, never who or what.';

revoke all on function public.admin_retention_weeks(timestamptz, integer) from public, anon;
revoke all on function public.admin_cohorts(timestamptz, integer) from public, anon;
grant execute on function public.admin_retention_weeks(timestamptz, integer) to authenticated;
grant execute on function public.admin_cohorts(timestamptz, integer) to authenticated;

-- Let the Data API see the new table and functions straight away.
notify pgrst, 'reload schema';
