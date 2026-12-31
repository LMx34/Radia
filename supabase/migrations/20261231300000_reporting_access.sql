-- Read-only reporting: a login (radia_reporter) that can read the views in the
-- `reporting` schema and none of Radia's own tables, for the co-owners' weekly
-- report. (Supabase opens the `net` schema to every login, which we can't
-- change: see .claude/rules/database.md.)
--
-- - People and groups appear only as anonymous IDs. They stay the same from
--   week to week, and can't be turned back into an account without the salt
--   in private.reporting_salt, which the login can't read.
-- - No names, email addresses, photos, songs, captions, comment text or group
--   names. Dates are Brisbane dates, not exact times.
-- - Nothing about a reveal still to come, or a Midweek Mix still open, so it
--   never shows who's locked in.
-- - The login is made without a password, so nobody can use it until a
--   co-owner sets one on that project. Never put the password in the code.
-- - The schema isn't in the Data API's list, and the app's own roles get no
--   access to it.
--
-- A new view here must keep to these rules, and `radia_reporter` must never be
-- granted anything outside `reporting`.

create role radia_reporter with nologin noinherit nocreatedb nocreaterole noreplication nobypassrls connection limit 3;

comment on role radia_reporter is
  'Reads the reporting schema''s anonymous views, and nothing else. For the weekly report.';

-- A second safeguard: it has no right to write anything in any case.
alter role radia_reporter set default_transaction_read_only = on;
alter role radia_reporter set statement_timeout = '15s';
alter role radia_reporter set idle_in_transaction_session_timeout = '30s';
alter role radia_reporter set search_path = reporting;

-- --- Anonymous IDs -----------------------------------------------------------------

create table private.reporting_salt (
  id boolean primary key default true check (id),
  salt text not null default gen_random_uuid()::text || gen_random_uuid()::text
);

comment on table private.reporting_salt is
  'What makes the reporting views'' anonymous IDs impossible to work back. Never readable by radia_reporter. Changing it changes every ID.';

insert into private.reporting_salt default values;
alter table private.reporting_salt enable row level security;
revoke all on table private.reporting_salt from public, anon, authenticated;

create view private.reporting_people as
  select profiles.id as user_id,
         left(encode(sha256(convert_to('person:' || salted.salt || profiles.id::text, 'UTF8')), 'hex'), 12) as person
    from public.profiles
    cross join private.reporting_salt as salted;

create view private.reporting_groups as
  select groups.id as group_id,
         left(encode(sha256(convert_to('group:' || salted.salt || groups.id::text, 'UTF8')), 'hex'), 12) as group_ref
    from public.groups
    cross join private.reporting_salt as salted;

revoke all on private.reporting_people, private.reporting_groups from public, anon, authenticated;

-- --- The views ---------------------------------------------------------------------

create schema reporting;
revoke all on schema reporting from public;

create view reporting.people as
  select anon.person,
         (profiles.created_at at time zone 'Australia/Brisbane')::date as joined_on,
         coalesce(users.raw_app_meta_data ->> 'provider', 'email') as sign_up_method,
         profiles.name_confirmed,
         (select count(*) from public.friendships where friendships.user_id = profiles.id)::integer as friends,
         (select count(*) from public.group_members where group_members.user_id = profiles.id)::integer as groups,
         exists (select 1 from public.push_subscriptions where push_subscriptions.user_id = profiles.id) as notifications_on,
         profiles.activity_score
    from public.profiles
    join private.reporting_people as anon on anon.user_id = profiles.id
    left join auth.users on users.id = profiles.id;

comment on view reporting.people is 'One row per account, as an anonymous ID.';

create view reporting.reveal_weeks as
  select anon.person,
         weeks.reveal_at,
         pick.id is not null as picked,
         (pick.created_at at time zone 'Australia/Brisbane')::date as picked_on,
         pick.caption is not null as has_caption,
         case when pick.id is not null then
           (select count(*) from public.likes where likes.pick_id = pick.id)::integer end as likes_received,
         case when pick.id is not null then
           (select count(*) from public.comments where comments.pick_id = pick.id and comments.user_id <> pick.user_id)::integer end as comments_received,
         case when pick.id is not null then
           (select count(*) from public.post_listens where post_listens.pick_id = pick.id and post_listens.user_id <> pick.user_id)::integer end as listeners,
         (opened.opened_at at time zone 'Australia/Brisbane')::date as opened_on,
         opened.opened_at < weeks.reveal_at + interval '24 hours' as opened_within_24h
    from (select distinct picks.reveal_at from public.picks where picks.reveal_at <= now()) as weeks
    join public.profiles on profiles.created_at <= weeks.reveal_at
    join private.reporting_people as anon on anon.user_id = profiles.id
    left join public.picks as pick on pick.user_id = profiles.id and pick.reveal_at = weeks.reveal_at
    left join public.reveal_opens as opened on opened.user_id = profiles.id and opened.reveal_at = weeks.reveal_at;

comment on view reporting.reveal_weeks is
  'One row per person per past reveal they had an account for, whether or not they picked. Never a reveal still to come. The opened columns are empty before reporting.tracking.reveal_opens_since.';

create view reporting.activity_days as
  select anon.person, activity.day, activity.visits
    from public.activity_days as activity
    join private.reporting_people as anon on anon.user_id = activity.user_id;

comment on view reporting.activity_days is 'One row per person per Brisbane date they opened Radia. 0 visits means a visit that ran past midnight.';

create view reporting.engagement_days as
  select anon.person,
         happened.day,
         happened.action,
         sum(happened.amount)::integer as amount
    from (
      select user_id, (created_at at time zone 'Australia/Brisbane')::date as day, 'like' as action, 1 as amount from public.likes
      union all
      select user_id, (created_at at time zone 'Australia/Brisbane')::date, case when parent_id is null then 'comment' else 'reply' end, 1 from public.comments
      union all
      select user_id, day, 'preview_play', plays from public.playback_days
      union all
      select user_id, day, 'spotify_open', opens from public.spotify_open_days
    ) as happened
    join private.reporting_people as anon on anon.user_id = happened.user_id
    group by anon.person, happened.day, happened.action;

comment on view reporting.engagement_days is
  'How often each person did each thing on a Brisbane date: like, comment, reply (on Feed posts), preview_play, spotify_open.';

create view reporting.group_weeks as
  select anon.group_ref,
         (groups.created_at at time zone 'Australia/Brisbane')::date as created_on,
         weeks.reveal_at,
         count(*)::integer as members,
         count(pick.id)::integer as picked
    from (select distinct picks.reveal_at from public.picks where picks.reveal_at <= now()) as weeks
    join public.group_members as member on member.joined_at <= weeks.reveal_at
    join public.groups on groups.id = member.group_id
    join private.reporting_groups as anon on anon.group_id = groups.id
    left join public.picks as pick on pick.user_id = member.user_id and pick.reveal_at = weeks.reveal_at
    group by anon.group_ref, groups.created_at, weeks.reveal_at;

comment on view reporting.group_weeks is
  'Each group at each past reveal: today''s members who had joined by then, and how many picked. People who have since left aren''t counted.';

create view reporting.mix_weeks as
  select anon.person,
         prompt.opens_on,
         opened.user_id is not null as opened,
         answer.id is not null as answered,
         (select count(*) from public.mix_listens as heard
           join public.mix_answers as theirs on theirs.id = heard.answer_id
          where heard.user_id = profiles.id and theirs.prompt_id = prompt.id)::integer as answers_heard,
         (select count(*) from public.mix_likes as liked
           join public.mix_answers as theirs on theirs.id = liked.answer_id
          where liked.user_id = profiles.id and theirs.prompt_id = prompt.id)::integer as likes_given,
         (select count(*) from public.mix_comments as written
           join public.mix_answers as theirs on theirs.id = written.answer_id
          where written.user_id = profiles.id and theirs.prompt_id = prompt.id)::integer as comments_written
    from public.mix_prompts as prompt
    join public.profiles on profiles.created_at <= prompt.closes_at
    join private.reporting_people as anon on anon.user_id = profiles.id
    left join public.mix_opens as opened on opened.prompt_id = prompt.id and opened.user_id = profiles.id
    left join public.mix_answers as answer on answer.prompt_id = prompt.id and answer.user_id = profiles.id
    where prompt.closes_at <= now();

comment on view reporting.mix_weeks is
  'One row per person per Midweek Mix that has closed. Opened, and answers_heard, are empty before reporting.tracking.mix_metrics_since.';

create view reporting.suggestion_requests as
  select anon.person,
         (asked.requested_at at time zone 'Australia/Brisbane')::date as requested_on,
         (asked.accepted_at at time zone 'Australia/Brisbane')::date as accepted_on
    from public.suggestion_friend_requests as asked
    join private.reporting_people as anon on anon.user_id = asked.user_id;

comment on view reporting.suggestion_requests is 'Friend requests sent from "People you might know", by the person who asked. Never who they asked.';

create view reporting.timing_days as
  select (timings.recorded_at at time zone 'Australia/Brisbane')::date as day,
         timings.kind,
         (count(*) filter (where timings.ok))::integer as samples,
         (count(*) filter (where not timings.ok))::integer as failures,
         round(percentile_cont(0.5) within group (order by timings.ms) filter (where timings.ok))::integer as p50_ms,
         round(percentile_cont(0.95) within group (order by timings.ms) filter (where timings.ok))::integer as p95_ms
    from public.timings
    group by 1, 2;

comment on view reporting.timing_days is 'How long each action took, per Brisbane date (samples and percentiles count successes only, as the admin centre does). Kept for 90 days.';

create view reporting.tracking as
  select settings.reveal_tracking_started_at as reveal_opens_since,
         settings.mix_tracking_started_at as mix_metrics_since
    from public.app_settings as settings;

comment on view reporting.tracking is 'When reveal opens and Midweek Mix metrics began to be recorded.';

-- --- Who may read them ---------------------------------------------------------------

revoke all on all tables in schema reporting from public, anon, authenticated, service_role;
grant usage on schema reporting to radia_reporter;
grant select on all tables in schema reporting to radia_reporter;
