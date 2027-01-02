-- Radia Agents, run 3 (docs/specs/radia-agents.md): the weekly reports, and
-- the recommendations made in them.
--
-- - agent_reports: one per reveal. The app's server writes each in steps,
--   saving as it goes, so a stop part-way carries on from the last one.
-- - agent_recommendations: a published report's suggested actions, which the
--   admins mark as done or dropped.
--
-- Nobody reads or writes the tables directly, and they're never added to the
-- `reporting` views. What a report or a note says is never in an error, as
-- Postgres writes errors to its log: everything is checked first, and refused
-- in fixed words.
--
-- It also lets the server call the dashboard's figures functions that
-- get_figures uses, as the report is written with no admin logged in.

create table public.agent_reports (
  id uuid primary key default gen_random_uuid(),
  -- The reveal's Brisbane date.
  reveal_date date not null unique,
  status text not null default 'writing' check (status in ('writing', 'published', 'failed')),
  origin text not null check (origin in ('written', 'test', 'imported')),
  figures jsonb,
  -- What's been said with Claude so far, in its own format. Emptied once published.
  messages jsonb not null default '[]' check (jsonb_typeof(messages) = 'array'),
  words jsonb,
  microdollars bigint not null default 0 check (microdollars >= 0),
  failed_tries integer not null default 0,
  problem text,
  -- The run that's writing it, if any, and when it began.
  run_id uuid,
  run_started_at timestamptz,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  check ((run_id is null) = (run_started_at is null)),
  check ((status = 'published') = (published_at is not null)),
  check (status <> 'published' or words is not null)
);

comment on table public.agent_reports is
  'The weekly reports, one per reveal. Written only by the agent_* functions, and never changed once published.';

create table public.agent_recommendations (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.agent_reports (id) on delete cascade,
  place integer not null,
  title text not null,
  what text not null,
  evidence text not null,
  measure text not null,
  check_on date not null,
  area text not null check (area in ('Product', 'Marketing', 'Outreach')),
  effort text not null check (effort in ('High', 'Medium', 'Low')),
  confidence text not null check (confidence in ('High', 'Medium', 'Low')),
  status text not null default 'open' check (status in ('open', 'done', 'dropped')),
  note text check (char_length(note) <= 500),
  -- Who last marked it, and when.
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  unique (report_id, place)
);

comment on table public.agent_recommendations is
  'The actions suggested in each weekly report, and what the admins say became of them.';

alter table public.agent_reports enable row level security;
alter table public.agent_recommendations enable row level security;
revoke all on table public.agent_reports, public.agent_recommendations from public, anon, authenticated;
grant all on table public.agent_reports, public.agent_recommendations to service_role;

-- --- Reading ---------------------------------------------------------------------

-- Why a report isn't being written, if it isn't: the last try's problem, or
-- that it stopped without saying so. Null while one is under way, and once
-- it's published.
create function private.agent_report_problem(p_report public.agent_reports)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_report.status = 'writing' and not private.agent_still_answering(p_report.run_started_at)
      then coalesce(p_report.problem, 'It stopped part-way.')
    else p_report.problem
  end;
$$;

revoke all on function private.agent_report_problem(public.agent_reports) from public, anon, authenticated;

create function public.agent_list_reports()
returns table (reveal_date date, status text, headline text, origin text, published_at timestamptz, problem text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin_or_server();
  return query
    select report.reveal_date, report.status, report.words ->> 'headline', report.origin, report.published_at, private.agent_report_problem(report)
      from public.agent_reports as report
      order by report.reveal_date desc;
end;
$$;

comment on function public.agent_list_reports() is 'Admins and the server: every weekly report, newest first. One being written has a problem only while no run is under way.';

create function public.agent_read_report(p_reveal_date date)
returns table (reveal_date date, status text, origin text, figures jsonb, words jsonb, microdollars bigint, published_at timestamptz, problem text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin_or_server();
  return query
    select report.reveal_date, report.status, report.origin, report.figures, report.words, report.microdollars, report.published_at, private.agent_report_problem(report)
      from public.agent_reports as report
      where report.reveal_date = p_reveal_date or (p_reveal_date is null and report.status = 'published')
      order by report.reveal_date desc
      limit 1;
end;
$$;

comment on function public.agent_read_report(date) is
  'Admins and the server: the report for a reveal, or the latest published one without a date. None if there isn''t one.';

create function public.agent_list_recommendations(p_reveal_date date)
returns table (
  id uuid, reveal_date date, place integer, title text, what text, evidence text, measure text, check_on date,
  area text, effort text, confidence text, status text, note text, decided_by_name text, decided_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin_or_server();
  return query
    select suggested.id, report.reveal_date, suggested.place, suggested.title, suggested.what, suggested.evidence, suggested.measure,
           suggested.check_on, suggested.area, suggested.effort, suggested.confidence, suggested.status, suggested.note,
           person.display_name, suggested.decided_at
      from public.agent_recommendations as suggested
      join public.agent_reports as report on report.id = suggested.report_id
      left join public.profiles as person on person.id = suggested.decided_by
      where p_reveal_date is null or report.reveal_date = p_reveal_date
      order by report.reveal_date desc, suggested.place;
end;
$$;

comment on function public.agent_list_recommendations(date) is
  'Admins and the server: a report''s recommendations in order, or every report''s without a date. No name once whoever marked one is gone.';

-- --- Marking a recommendation --------------------------------------------------------

create function public.agent_mark_recommendation(p_id uuid, p_status text, p_note text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if p_status is null or p_status not in ('open', 'done', 'dropped') then
    raise exception 'A recommendation is open, done or dropped' using errcode = '22023';
  end if;
  if char_length(p_note) > 500 then
    raise exception 'A note can be 500 characters at most' using errcode = '22023';
  end if;
  update public.agent_recommendations as suggested
    set status = p_status, note = nullif(btrim(p_note), ''), decided_by = (select auth.uid()), decided_at = now()
    where suggested.id = p_id;
  if not found then
    raise exception 'There''s no such recommendation' using errcode = 'P0002';
  end if;
end;
$$;

comment on function public.agent_mark_recommendation(uuid, text, text) is
  'Admins: marks a recommendation as open, done or dropped, with a note. The last one counts. Refuses 22023 (status or note) and P0002 (no such one).';

-- --- Writing one, by the app's server --------------------------------------------------

create function public.agent_start_report(p_reveal_at timestamptz, p_origin text, p_again boolean)
returns table (report_id uuid, run_id uuid, figures jsonb, messages jsonb, microdollars bigint)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  reveal_day constant date := (p_reveal_at at time zone 'Australia/Brisbane')::date;
  report public.agent_reports;
begin
  if p_reveal_at is null or p_reveal_at > now() - interval '24 hours' then
    raise exception 'A report is only written for a reveal at least 24 hours old' using errcode = '22023';
  end if;
  if p_origin is null or p_origin not in ('written', 'test') then
    raise exception 'A report is written or a test' using errcode = '22023';
  end if;

  insert into public.agent_reports (reveal_date, origin) values (reveal_day, p_origin)
    on conflict (reveal_date) do nothing;
  -- Held until the end, so of two starts at once only one goes through.
  select * into report from public.agent_reports as one where one.reveal_date = reveal_day for update;
  if report.status = 'published'
     or private.agent_still_answering(report.run_started_at)
     or (report.status = 'failed' and p_again is not true) then
    return;
  end if;

  return query
    update public.agent_reports as one
      set status = 'writing',
          origin = p_origin,
          problem = null,
          failed_tries = case when p_again then 0 else one.failed_tries end,
          run_id = gen_random_uuid(),
          run_started_at = now()
      where one.id = report.id
      returning one.id, one.run_id, one.figures, one.messages, one.microdollars;
end;
$$;

comment on function public.agent_start_report(timestamptz, text, boolean) is
  'The app''s server only: starts the report for a reveal, or carries on from its last saved step. No row when it''s published, being written (for 6 minutes at most), or failed and not asked for again. Refuses 22023 for a reveal under 24 hours old.';

create function public.agent_save_report_step(p_report_id uuid, p_run_id uuid, p_figures jsonb, p_messages jsonb, p_microdollars bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if jsonb_typeof(coalesce(p_messages, '[]')) <> 'array' or coalesce(p_microdollars, 0) < 0 then
    raise exception 'That isn''t a step of a report' using errcode = '22023';
  end if;
  update public.agent_reports as report
    set figures = coalesce(p_figures, report.figures),
        messages = report.messages || coalesce(p_messages, '[]'),
        microdollars = report.microdollars + coalesce(p_microdollars, 0)
    where report.id = p_report_id and report.run_id = p_run_id;
  if not found then
    raise exception 'That run isn''t the report''s current one' using errcode = '55000';
  end if;
end;
$$;

comment on function public.agent_save_report_step(uuid, uuid, jsonb, jsonb, bigint) is
  'The app''s server only: saves the figures (if given), adds messages in Claude''s format, and adds to what it has cost. Refuses 55000 once the run isn''t the current one.';

-- Adds a report's recommendations from its actions, all or none. Each may have
-- a status and a note, when they're imported. Everything is checked here
-- first, as a table's own check would put the row in the error.
create function private.agent_add_recommendations(p_report_id uuid, p_actions jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if jsonb_typeof(p_actions) is distinct from 'array' then
    raise exception 'Those aren''t a report''s actions' using errcode = '22023';
  end if;
  if exists (
    select 1
      from jsonb_array_elements(p_actions) as given(action)
      where exists (
              select 1 from unnest(array['title', 'what', 'evidence', 'measure']) as part(name)
                where jsonb_typeof(given.action -> part.name) is distinct from 'string' or btrim(given.action ->> part.name) = ''
            )
         or coalesce(given.action ->> 'check_on', '') !~ '^\d{4}-\d\d-\d\d$'
         or not pg_input_is_valid(given.action ->> 'check_on', 'date')
         or coalesce(given.action ->> 'area', '') not in ('Product', 'Marketing', 'Outreach')
         or coalesce(given.action ->> 'effort', '') not in ('High', 'Medium', 'Low')
         or coalesce(given.action ->> 'confidence', '') not in ('High', 'Medium', 'Low')
         or coalesce(given.action ->> 'status', 'open') not in ('open', 'done', 'dropped')
         or char_length(given.action ->> 'note') > 500
  ) then
    raise exception 'Those aren''t a report''s actions' using errcode = '22023';
  end if;

  insert into public.agent_recommendations (report_id, place, title, what, evidence, measure, check_on, area, effort, confidence, status, note)
    select p_report_id, given.place, given.action ->> 'title', given.action ->> 'what', given.action ->> 'evidence', given.action ->> 'measure',
           (given.action ->> 'check_on')::date, given.action ->> 'area', given.action ->> 'effort', given.action ->> 'confidence',
           coalesce(given.action ->> 'status', 'open'), nullif(btrim(given.action ->> 'note'), '')
      from jsonb_array_elements(p_actions) with ordinality as given(action, place);
end;
$$;

revoke all on function private.agent_add_recommendations(uuid, jsonb) from public, anon, authenticated;

create function public.agent_publish_report(p_report_id uuid, p_run_id uuid, p_words jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  current_figures jsonb;
begin
  select report.figures into current_figures
    from public.agent_reports as report
    where report.id = p_report_id and report.run_id = p_run_id
    for update;
  if not found then
    raise exception 'That run isn''t the report''s current one' using errcode = '55000';
  end if;
  if coalesce(btrim(p_words ->> 'headline'), '') = '' then
    raise exception 'A report needs its words' using errcode = '22023';
  end if;

  perform private.agent_add_recommendations(p_report_id, p_words -> 'actions');
  update public.agent_reports as report
    set status = 'published', words = p_words, published_at = now(), messages = '[]', problem = null, run_id = null, run_started_at = null
    where report.id = p_report_id;
end;
$$;

comment on function public.agent_publish_report(uuid, uuid, jsonb) is
  'The app''s server only: publishes a report and makes its actions recommendations, all or none. What was said with Claude isn''t kept. Refuses 55000 once the run isn''t the current one.';

create function public.agent_report_failed(p_report_id uuid, p_run_id uuid, p_problem text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.agent_reports as report
    set failed_tries = report.failed_tries + 1,
        status = case when report.failed_tries + 1 >= 3 then 'failed' else 'writing' end,
        problem = left(p_problem, 500),
        run_id = null,
        run_started_at = null
    where report.id = p_report_id and report.run_id = p_run_id;
$$;

comment on function public.agent_report_failed(uuid, uuid, text) is
  'The app''s server only: this try failed, so another may start; the third marks the report as failed. Does nothing once the run isn''t the current one.';

create function public.agent_import_report(p_reveal_date date, p_published_at timestamptz, p_figures jsonb, p_words jsonb, p_recommendations jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  new_id uuid;
begin
  if p_reveal_date is null or p_published_at is null or coalesce(btrim(p_words ->> 'headline'), '') = '' then
    raise exception 'A report needs its date, when it was published and its words' using errcode = '22023';
  end if;
  -- The page needs each of these, and there's no changing a report once it's in.
  if jsonb_typeof(p_figures -> 'headline') is distinct from 'object'
     or jsonb_typeof(p_words -> 'insights') is distinct from 'object'
     or exists (select 1 from unnest(array['summary', 'actions', 'follow_ups', 'tables']) as part(name) where jsonb_typeof(p_words -> part.name) is distinct from 'array') then
    raise exception 'A report needs its figures and every part of its words' using errcode = '22023';
  end if;
  insert into public.agent_reports (reveal_date, status, origin, figures, words, published_at)
    values (p_reveal_date, 'published', 'imported', p_figures, p_words, p_published_at)
    on conflict (reveal_date) do nothing
    returning agent_reports.id into new_id;
  if new_id is not null then
    perform private.agent_add_recommendations(new_id, coalesce(p_recommendations, '[]'));
  end if;
end;
$$;

comment on function public.agent_import_report(date, timestamptz, jsonb, jsonb, jsonb) is
  'The app''s server only: adds a report written before Radia Agents, with its recommendations (each may have a status and a note). Changes nothing if that reveal has a report.';

-- --- The figures it's made from ----------------------------------------------------------

create function public.agent_join_days()
returns table (day date, accounts integer)
language sql
stable
security definer
set search_path = ''
as $$
  select (person.created_at at time zone 'Australia/Brisbane')::date, count(*)::integer
    from public.profiles as person
    group by 1
    order by 1;
$$;

comment on function public.agent_join_days() is
  'The app''s server only: how many accounts joined on each Brisbane day anyone did, oldest first. It stands in for admin_users(), which holds names, when no admin is logged in.';

-- These refused everyone but admins. Now the server may call them too, and
-- nothing else about them changes: only the first check, in exactly the
-- functions named here. private.require_admin() itself stays as strict as it was.
create or replace function private.require_revealed_weeks(p_latest timestamptz, p_weeks integer)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin_or_server();
  if p_latest is null or p_latest > now() then
    raise exception 'Retention is only worked out for reveals that have happened' using errcode = '22023';
  end if;
  if p_weeks is null or p_weeks not between 1 and 26 then
    raise exception 'Ask for 1 to 26 weeks' using errcode = '22023';
  end if;
end;
$$;

do $do$
declare
  name text;
  definition text;
  admins_only constant text := 'perform private.require_admin();';
begin
  foreach name in array array[
    'admin_user_totals', 'admin_daily_activity', 'admin_pick_rate', 'admin_churn',
    'admin_timing_summary', 'admin_timing_daily', 'admin_timing_breakdown',
    'admin_daily_playbacks', 'admin_playback_months', 'admin_daily_spotify_opens', 'admin_spotify_open_months',
    'admin_daily_suggestion_friends', 'admin_suggestion_friend_totals', 'admin_gif_comment_counts', 'admin_gif_comment_total',
    'admin_mix_prompts', 'admin_notification_stats', 'admin_daily_golden_records', 'admin_golden_record_months', 'admin_feedback_summary'
  ] loop
    -- Fails if there isn't exactly one function of that name.
    definition := pg_get_functiondef(('public.' || name)::regproc);
    if position(admins_only in definition) = 0 then
      raise exception '% doesn''t check for an admin as expected', name;
    end if;
    execute replace(definition, admins_only, 'perform private.require_admin_or_server();');
  end loop;
end;
$do$;

grant execute on function
  public.admin_user_totals(),
  public.admin_daily_activity(date, date),
  public.admin_pick_rate(timestamptz),
  public.admin_churn(timestamptz),
  public.admin_timing_summary(timestamptz),
  public.admin_timing_daily(text, date, date),
  public.admin_timing_breakdown(text, timestamptz),
  public.admin_daily_playbacks(date, date),
  public.admin_playback_months(date),
  public.admin_daily_spotify_opens(date, date),
  public.admin_spotify_open_months(date),
  public.admin_daily_suggestion_friends(date, date),
  public.admin_suggestion_friend_totals(),
  public.admin_gif_comment_counts(date, date),
  public.admin_gif_comment_total(),
  public.admin_retention_weeks(timestamptz, integer),
  public.admin_cohorts(timestamptz, integer),
  public.admin_mix_prompts(),
  public.admin_notification_stats(),
  public.admin_golden_record_weeks(timestamptz, integer),
  public.admin_daily_golden_records(date, date),
  public.admin_golden_record_months(date),
  public.admin_feedback_summary()
to service_role;

-- --- Who may call what ---------------------------------------------------------------

revoke all on function
  public.agent_list_reports(),
  public.agent_read_report(date),
  public.agent_list_recommendations(date),
  public.agent_mark_recommendation(uuid, text, text),
  public.agent_start_report(timestamptz, text, boolean),
  public.agent_save_report_step(uuid, uuid, jsonb, jsonb, bigint),
  public.agent_publish_report(uuid, uuid, jsonb),
  public.agent_report_failed(uuid, uuid, text),
  public.agent_import_report(date, timestamptz, jsonb, jsonb, jsonb),
  public.agent_join_days()
from public, anon, authenticated;

grant execute on function
  public.agent_list_reports(),
  public.agent_read_report(date),
  public.agent_list_recommendations(date)
to authenticated, service_role;

grant execute on function public.agent_mark_recommendation(uuid, text, text) to authenticated;

grant execute on function
  public.agent_start_report(timestamptz, text, boolean),
  public.agent_save_report_step(uuid, uuid, jsonb, jsonb, bigint),
  public.agent_publish_report(uuid, uuid, jsonb),
  public.agent_report_failed(uuid, uuid, text),
  public.agent_import_report(date, timestamptz, jsonb, jsonb, jsonb),
  public.agent_join_days()
to service_role;

-- --- The timer -------------------------------------------------------------------------

-- Asks the app to write the latest reveal's report, or carry on with it. It
-- does nothing once that's published, so calling again is harmless.
create function private.write_agent_report()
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
    url := site_url || '/api/agents/report',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;

revoke all on function private.write_agent_report() from public, anon, authenticated;

-- Every 10 minutes from 1:30pm to 3:30pm on Mondays (Brisbane; Cron runs in
-- UTC, 10 hours behind).
select cron.schedule('radia-agents-report-1pm', '30,40,50 3 * * 1', 'select private.write_agent_report()');
select cron.schedule('radia-agents-report-2pm', '*/10 4 * * 1', 'select private.write_agent_report()');
select cron.schedule('radia-agents-report-3pm', '0,10,20,30 5 * * 1', 'select private.write_agent_report()');

-- Let the Data API see the new tables and functions straight away.
notify pgrst, 'reload schema';
