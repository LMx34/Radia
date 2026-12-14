-- Friends via suggestions: which friend requests came from "Add friend" on a
-- "People you might know" row, and which of them became friendships, for the
-- admin centre's Overview card and chart.
--
-- - suggestion_friend_requests: one row per asker and person asked, written
--   only by request_friend_from_suggestion() and the trigger below. Nobody
--   reads or writes it through the API, their own rows included.
-- - request_friend_from_suggestion(p_person_id): exactly send_friend_request,
--   plus the record.
-- - accepted_at is set when the two become friends while that request is
--   waiting, however it happens (Accept, or them asking back).
-- - admin_daily_suggestion_friends and admin_suggestion_friend_totals: counts
--   only, never who asked whom. Admins only.


-- ---------------------------------------------------------------------------
-- The records
-- ---------------------------------------------------------------------------

create table public.suggestion_friend_requests (
  user_id uuid not null references public.profiles (id) on delete cascade,
  suggested_id uuid not null references public.profiles (id) on delete cascade,
  requested_at timestamptz not null default now(),
  accepted_at timestamptz,
  primary key (user_id, suggested_id),
  constraint suggestion_friend_requests_not_self check (user_id <> suggested_id),
  constraint suggestion_friend_requests_accepted_after check (accepted_at is null or accepted_at >= requested_at)
);

comment on table public.suggestion_friend_requests is
  'Friend requests sent with "Add friend" on a friend suggestion (one row per asker and person asked, the first time), and when they were accepted. Written only by request_friend_from_suggestion() and its trigger; read only by the admin_* functions, as counts.';

-- Deleting an account removes the records about it, and the daily figures
-- look rows up by day.
create index suggestion_friend_requests_suggested_id_idx
  on public.suggestion_friend_requests (suggested_id);
create index suggestion_friend_requests_requested_at_idx
  on public.suggestion_friend_requests (requested_at);
create index suggestion_friend_requests_accepted_at_idx
  on public.suggestion_friend_requests (accepted_at)
  where accepted_at is not null;

alter table public.suggestion_friend_requests enable row level security;
revoke all on table public.suggestion_friend_requests from anon, authenticated;
grant all on table public.suggestion_friend_requests to service_role;


-- ---------------------------------------------------------------------------
-- "Add friend" on a suggestion
-- ---------------------------------------------------------------------------

-- Sends the request exactly as send_friend_request does (same answers, same
-- errors) and records it when this tap sent a new request ('sent') or made
-- you friends because they'd asked you ('friend', sent and accepted at once).
-- Asking again while a request waits, or asking a friend, records nothing;
-- the first record for a pair is never replaced.
create function public.request_friend_from_suggestion(p_person_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  before text;
  linked text;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  before := private.relation(me, p_person_id);
  linked := public.send_friend_request(p_person_id);

  if before = 'none' and linked = 'sent' then
    insert into public.suggestion_friend_requests (user_id, suggested_id, requested_at)
    values (me, p_person_id, now())
    on conflict (user_id, suggested_id) do nothing;
  elsif before = 'received' and linked = 'friend' then
    insert into public.suggestion_friend_requests as records (user_id, suggested_id, requested_at, accepted_at)
    values (me, p_person_id, now(), now())
    on conflict (user_id, suggested_id) do update
      set accepted_at = now()
      where records.accepted_at is null;
  end if;
  return linked;
end;
$$;

comment on function public.request_friend_from_suggestion(uuid) is
  '"Add friend" on a friend suggestion: send_friend_request, and a record of it for the admin centre''s counts (the caller as the asker).';

revoke all on function public.request_friend_from_suggestion(uuid) from public, anon;
grant execute on function public.request_friend_from_suggestion(uuid) to authenticated;


-- ---------------------------------------------------------------------------
-- Marking a record accepted
-- ---------------------------------------------------------------------------

-- A request goes when it's accepted, declined or cancelled, or when the two
-- become friends another way. Accepting removes it before making the
-- friendship, so this waits for the end of the transaction: if the two are
-- friends by then, the request was a yes.
create function private.after_friend_request_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.friendships
    where friendships.user_id = old.from_id and friendships.friend_id = old.to_id
  ) then
    update public.suggestion_friend_requests
    set accepted_at = now()
    where suggestion_friend_requests.user_id = old.from_id
      and suggestion_friend_requests.suggested_id = old.to_id
      and suggestion_friend_requests.accepted_at is null;
  end if;
  return null;
end;
$$;

revoke all on function private.after_friend_request_removed() from public;

create constraint trigger friend_requests_mark_suggestion_accepted
  after delete on public.friend_requests
  deferrable initially deferred
  for each row execute function private.after_friend_request_removed();


-- ---------------------------------------------------------------------------
-- The admin centre's figures
-- ---------------------------------------------------------------------------

-- One row per Brisbane date from p_from to p_to (inclusive): requests sent
-- from suggestions that day, and suggestion friendships accepted that day,
-- zeros for empty days. p_from null starts at the first day with a record
-- (or p_to if there's none), at most 999 days back, so the answer fits the
-- Data API's 1 000-row answers.
create function public.admin_daily_suggestion_friends(p_from date, p_to date)
returns table (day date, requests integer, accepted integer)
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
    select greatest(
             coalesce(least(min((records.requested_at at time zone 'Australia/Brisbane')::date), p_to), p_to),
             p_to - 999
           )
      into first_day
      from public.suggestion_friend_requests as records;
  end if;
  if p_to < first_day or p_to - first_day > 3660 then
    raise exception 'The range must run forwards, over at most 3660 days' using errcode = '22023';
  end if;

  return query
    with
      sent as (
        select (records.requested_at at time zone 'Australia/Brisbane')::date as day, count(*)::integer as n
        from public.suggestion_friend_requests as records
        where records.requested_at >= (first_day::timestamp at time zone 'Australia/Brisbane')
          and records.requested_at < ((p_to + 1)::timestamp at time zone 'Australia/Brisbane')
        group by 1
      ),
      accepted as (
        select (records.accepted_at at time zone 'Australia/Brisbane')::date as day, count(*)::integer as n
        from public.suggestion_friend_requests as records
        where records.accepted_at >= (first_day::timestamp at time zone 'Australia/Brisbane')
          and records.accepted_at < ((p_to + 1)::timestamp at time zone 'Australia/Brisbane')
        group by 1
      )
    select dates.day::date,
           coalesce(sent.n, 0),
           coalesce(accepted.n, 0)
      from generate_series(first_day, p_to, interval '1 day') as dates (day)
      left join sent on sent.day = dates.day::date
      left join accepted on accepted.day = dates.day::date
      order by dates.day;
end;
$$;

comment on function public.admin_daily_suggestion_friends(date, date) is
  'Admins only: requests sent from friend suggestions and suggestion friendships accepted, per Brisbane date, zeros for empty days. Counts only.';

-- Every request sent from a suggestion, and how many were accepted, all time.
create function public.admin_suggestion_friend_totals()
returns table (requests integer, accepted integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return query
    select count(*)::integer,
           (count(*) filter (where records.accepted_at is not null))::integer
      from public.suggestion_friend_requests as records;
end;
$$;

comment on function public.admin_suggestion_friend_totals() is
  'Admins only: all-time requests sent from friend suggestions, and how many were accepted. Counts only.';

revoke all on function public.admin_daily_suggestion_friends(date, date) from public, anon;
revoke all on function public.admin_suggestion_friend_totals() from public, anon;
grant execute on function public.admin_daily_suggestion_friends(date, date) to authenticated;
grant execute on function public.admin_suggestion_friend_totals() to authenticated;


-- Let the Data API see the changes straight away.
notify pgrst, 'reload schema';
