


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE SCHEMA IF NOT EXISTS "public";


ALTER SCHEMA "public" OWNER TO "pg_database_owner";


COMMENT ON SCHEMA "public" IS 'standard public schema';


SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."agent_reports" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "reveal_date" "date" NOT NULL,
    "status" "text" DEFAULT 'writing'::"text" NOT NULL,
    "origin" "text" NOT NULL,
    "figures" "jsonb",
    "messages" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "words" "jsonb",
    "microdollars" bigint DEFAULT 0 NOT NULL,
    "failed_tries" integer DEFAULT 0 NOT NULL,
    "problem" "text",
    "run_id" "uuid",
    "run_started_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "published_at" timestamp with time zone,
    CONSTRAINT "agent_reports_check" CHECK ((("run_id" IS NULL) = ("run_started_at" IS NULL))),
    CONSTRAINT "agent_reports_check1" CHECK ((("status" = 'published'::"text") = ("published_at" IS NOT NULL))),
    CONSTRAINT "agent_reports_check2" CHECK ((("status" <> 'published'::"text") OR ("words" IS NOT NULL))),
    CONSTRAINT "agent_reports_messages_check" CHECK (("jsonb_typeof"("messages") = 'array'::"text")),
    CONSTRAINT "agent_reports_microdollars_check" CHECK (("microdollars" >= 0)),
    CONSTRAINT "agent_reports_origin_check" CHECK (("origin" = ANY (ARRAY['written'::"text", 'test'::"text", 'imported'::"text"]))),
    CONSTRAINT "agent_reports_status_check" CHECK (("status" = ANY (ARRAY['writing'::"text", 'published'::"text", 'failed'::"text"])))
);


ALTER TABLE "public"."agent_reports" OWNER TO "postgres";


COMMENT ON TABLE "public"."agent_reports" IS 'The weekly reports, one per reveal. Written only by the agent_* functions, and never changed once published.';



CREATE TABLE IF NOT EXISTS "public"."mix_prompts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "opens_on" "date" NOT NULL,
    "prompt" "text" NOT NULL,
    "opens_at" timestamp with time zone,
    "closes_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "confirmed" boolean DEFAULT true NOT NULL,
    CONSTRAINT "mix_prompts_closes_after_it_opens" CHECK ((("opens_at" IS NOT NULL) AND ("closes_at" IS NOT NULL) AND ("closes_at" > "opens_at"))),
    CONSTRAINT "mix_prompts_opens_on_is_a_tuesday" CHECK (("isfinite"("opens_on") AND (EXTRACT("isodow" FROM "opens_on") = (2)::numeric))),
    CONSTRAINT "mix_prompts_prompt_length" CHECK ((("char_length"("prompt") <= 200) AND ("prompt" ~ '\S'::"text")))
);


ALTER TABLE "public"."mix_prompts" OWNER TO "postgres";


COMMENT ON TABLE "public"."mix_prompts" IS 'Midweek Mix prompts, one per week. Planned on the admin centre''s Midweek Mix page. To add one by hand, fill in only opens_on (a Tuesday) and prompt. Hidden from everyone until opens_at, and for good while it''s a draft.';



COMMENT ON COLUMN "public"."mix_prompts"."opens_on" IS 'The Tuesday it opens, Brisbane time.';



COMMENT ON COLUMN "public"."mix_prompts"."opens_at" IS 'Leave empty: worked out from opens_on (Tuesday 00:00:00, Brisbane time).';



COMMENT ON COLUMN "public"."mix_prompts"."closes_at" IS 'Leave empty: worked out from opens_on (Friday 23:59:59, Brisbane time). Answers are refused from this moment.';



COMMENT ON COLUMN "public"."mix_prompts"."confirmed" IS 'Whether it will be released. A draft (false) never is, whatever its date. Admins change it on the admin centre''s Midweek Mix page.';



CREATE OR REPLACE FUNCTION "public"."accept_friend_request"("p_person_id" "uuid") RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
  removed integer;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  delete from public.friend_requests
  where friend_requests.from_id = p_person_id and friend_requests.to_id = me;
  get diagnostics removed = row_count;
  if removed > 0 then
    perform private.befriend(me, p_person_id);
  end if;
  return private.relation(me, p_person_id);
end;
$$;


ALTER FUNCTION "public"."accept_friend_request"("p_person_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."add_friend"("p_code" "text") RETURNS TABLE("status" "text", "target_id" "uuid", "target_name" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
  cleaned text := private.clean_code(p_code);
  friend uuid;
  friend_name text;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;

  select personal_codes.user_id, profiles.display_name
  into friend, friend_name
  from public.personal_codes
  join public.profiles on profiles.id = personal_codes.user_id
  where personal_codes.code = cleaned;

  if friend is null then
    if exists (select 1 from public.groups where groups.invite_code = cleaned) then
      return query select 'group_code'::text, null::uuid, null::text;
    else
      return query select 'not_found'::text, null::uuid, null::text;
    end if;
  elsif friend = me then
    return query select 'yourself'::text, friend, friend_name;
  elsif private.befriend(me, friend) then
    return query select 'added'::text, friend, friend_name;
  else
    return query select 'already'::text, friend, friend_name;
  end if;
end;
$$;


ALTER FUNCTION "public"."add_friend"("p_code" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."add_friends_to_group"("p_group_id" "uuid", "p_friend_ids" "uuid"[]) RETURNS TABLE("added_id" "uuid")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if cardinality(p_friend_ids) > 200 then
    raise exception 'At most 200 friends at a time' using errcode = '22023';
  end if;
  -- Held until this is done, so the caller can't leave (and, as the last one
  -- in, delete the group) halfway through.
  perform 1 from public.group_members
  where group_members.group_id = p_group_id and group_members.user_id = me
  for key share;
  if not found then
    raise exception 'You''re not in that group.' using errcode = '42501';
  end if;

  return query
    with added as (
      insert into public.group_members (group_id, user_id)
      select p_group_id, friendships.friend_id
      from public.friendships
      join public.profiles as friend on friend.id = friendships.friend_id
      where friendships.user_id = me
        and friendships.friend_id = any (p_friend_ids)
        and friend.name_confirmed
        and private.friends_can_add_to_groups(friendships.friend_id)
      -- Always the same order, so two people adding the same friends at once
      -- can't block each other.
      order by friendships.friend_id
      on conflict do nothing
      returning group_members.user_id
    ),
    noted as (
      insert into public.unseen_group_adds (group_id, user_id)
      select p_group_id, added.user_id from added
      on conflict do nothing
    )
    select added.user_id from added;
end;
$$;


ALTER FUNCTION "public"."add_friends_to_group"("p_group_id" "uuid", "p_friend_ids" "uuid"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."add_friends_to_group"("p_group_id" "uuid", "p_friend_ids" "uuid"[]) IS 'Puts the caller''s friends in a group the caller is in, at most 200 at a time, and returns the ones really added. Leaves out anyone who isn''t their friend, has turned off being added, or is already in.';



CREATE OR REPLACE FUNCTION "public"."admin_churn"("p_reveal_at" timestamp with time zone) RETURNS TABLE("ever_picked" integer, "active" integer, "at_risk" integer, "churned" integer, "came_back" integer, "watchers" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  reveal_1 timestamptz := p_reveal_at - interval '7 days';
  reveal_2 timestamptz := p_reveal_at - interval '14 days';
  reveal_3 timestamptz := p_reveal_at - interval '21 days';
  first_day date := (p_reveal_at - interval '21 days') at time zone 'Australia/Brisbane';
  last_day date := p_reveal_at at time zone 'Australia/Brisbane';
begin
  perform private.require_admin_or_server();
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


ALTER FUNCTION "public"."admin_churn"("p_reveal_at" timestamp with time zone) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_churn"("p_reveal_at" timestamp with time zone) IS 'Admins only: active, at-risk, churned, came-back and still-visiting counts as of a revealed week. Counts only, never who or what.';



CREATE OR REPLACE FUNCTION "public"."admin_cohorts"("p_latest" timestamp with time zone, "p_weeks" integer) RETURNS TABLE("first_reveal_at" timestamp with time zone, "week" integer, "accounts" integer, "picked" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."admin_cohorts"("p_latest" timestamp with time zone, "p_weeks" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_cohorts"("p_latest" timestamp with time zone, "p_weeks" integer) IS 'Admins only: per join week and revealed week since, the accounts that joined and how many picked. Counts only, never who or what.';



CREATE OR REPLACE FUNCTION "public"."admin_confirm_mix_prompt"("p_opens_on" "date", "p_prompt" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  current_prompt public.mix_prompts := private.mix_prompt_to_change(p_opens_on);
  words text := private.tidy_mix_prompt(p_prompt);
begin
  if words = '' then
    raise exception 'Write a prompt first' using errcode = '22023';
  end if;
  if current_prompt.confirmed then
    if current_prompt.prompt = words then
      return; -- confirmed twice: nothing to change
    end if;
    raise exception 'That week is already confirmed' using errcode = '55000';
  end if;
  if now() >= coalesce(current_prompt.closes_at, (select times.closes_at from private.mix_week_times(p_opens_on) as times)) then
    raise exception 'That week has closed' using errcode = '55000';
  end if;

  if current_prompt.id is null then
    insert into public.mix_prompts (opens_on, prompt, confirmed) values (p_opens_on, words, true);
  else
    update public.mix_prompts set prompt = words, confirmed = true where mix_prompts.id = current_prompt.id;
  end if;
end;
$$;


ALTER FUNCTION "public"."admin_confirm_mix_prompt"("p_opens_on" "date", "p_prompt" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_confirm_mix_prompt"("p_opens_on" "date", "p_prompt" "text") IS 'Admins only: saves these words as a week''s prompt and confirms it. If its Tuesday has started it opens at once. Refuses a date off the schedule, a blank prompt or over 200 characters (22023), and a week that''s confirmed with other words or has closed (55000).';



CREATE OR REPLACE FUNCTION "public"."admin_daily_activity"("p_from" "date", "p_to" "date") RETURNS TABLE("day" "date", "active_users" integer, "visits" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  first_day date := p_from;
begin
  perform private.require_admin_or_server();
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


ALTER FUNCTION "public"."admin_daily_activity"("p_from" "date", "p_to" "date") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_daily_activity"("p_from" "date", "p_to" "date") IS 'Admins only: active users and visits per Brisbane date, zeros for empty days.';



CREATE OR REPLACE FUNCTION "public"."admin_daily_golden_records"("p_from" "date", "p_to" "date") RETURNS TABLE("day" "date", "golden_records" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  first_day date := p_from;
begin
  perform private.require_admin_or_server();
  if p_to is null then
    raise exception 'An end date is needed' using errcode = '22023';
  end if;
  if first_day is null then
    select greatest(coalesce(least(min(given.first_given_at at time zone 'Australia/Brisbane')::date, p_to), p_to), p_to - 999)
      into first_day
      from public.golden_records as given;
  end if;
  if p_to < first_day or p_to - first_day > 3660 then
    raise exception 'The range must run forwards, over at most 3660 days' using errcode = '22023';
  end if;

  return query
    with per_day as (
      select (given.first_given_at at time zone 'Australia/Brisbane')::date as day, count(*)::integer as n
        from public.golden_records as given
        where given.first_given_at >= (first_day::timestamp at time zone 'Australia/Brisbane')
          and given.first_given_at < ((p_to + 1)::timestamp at time zone 'Australia/Brisbane')
        group by 1
    )
    select dates.day::date, coalesce(per_day.n, 0)
      from generate_series(first_day, p_to, interval '1 day') as dates (day)
      left join per_day on per_day.day = dates.day::date
      order by dates.day;
end;
$$;


ALTER FUNCTION "public"."admin_daily_golden_records"("p_from" "date", "p_to" "date") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_daily_golden_records"("p_from" "date", "p_to" "date") IS 'Admins only: golden records per Brisbane day, by when each was first given. Counts only.';



CREATE OR REPLACE FUNCTION "public"."admin_daily_playbacks"("p_from" "date", "p_to" "date") RETURNS TABLE("day" "date", "plays" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  first_day date := p_from;
begin
  perform private.require_admin_or_server();
  if p_to is null then
    raise exception 'An end date is needed' using errcode = '22023';
  end if;
  if first_day is null then
    select greatest(coalesce(least(min(playback_days.day), p_to), p_to), p_to - 999)
      into first_day
      from public.playback_days;
  end if;
  if p_to < first_day or p_to - first_day > 3660 then
    raise exception 'The range must run forwards, over at most 3660 days' using errcode = '22023';
  end if;

  return query
    select dates.day::date,
           coalesce(sum(playback_days.plays), 0)::integer
      from generate_series(first_day, p_to, interval '1 day') as dates (day)
      left join public.playback_days on playback_days.day = dates.day::date
      group by dates.day
      order by dates.day;
end;
$$;


ALTER FUNCTION "public"."admin_daily_playbacks"("p_from" "date", "p_to" "date") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_daily_playbacks"("p_from" "date", "p_to" "date") IS 'Admins only: everyone''s preview plays per Brisbane date, zeros for empty days.';



CREATE OR REPLACE FUNCTION "public"."admin_daily_spotify_opens"("p_from" "date", "p_to" "date") RETURNS TABLE("day" "date", "opens" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  first_day date := p_from;
begin
  perform private.require_admin_or_server();
  if p_to is null then
    raise exception 'An end date is needed' using errcode = '22023';
  end if;
  if first_day is null then
    select greatest(coalesce(least(min(spotify_open_days.day), p_to), p_to), p_to - 999)
      into first_day
      from public.spotify_open_days;
  end if;
  if p_to < first_day or p_to - first_day > 3660 then
    raise exception 'The range must run forwards, over at most 3660 days' using errcode = '22023';
  end if;

  return query
    select dates.day::date,
           coalesce(sum(spotify_open_days.opens), 0)::integer
      from generate_series(first_day, p_to, interval '1 day') as dates (day)
      left join public.spotify_open_days on spotify_open_days.day = dates.day::date
      group by dates.day
      order by dates.day;
end;
$$;


ALTER FUNCTION "public"."admin_daily_spotify_opens"("p_from" "date", "p_to" "date") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_daily_spotify_opens"("p_from" "date", "p_to" "date") IS 'Admins only: everyone''s "Open in Spotify" taps per Brisbane date, zeros for empty days.';



CREATE OR REPLACE FUNCTION "public"."admin_daily_suggestion_friends"("p_from" "date", "p_to" "date") RETURNS TABLE("day" "date", "requests" integer, "accepted" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  first_day date := p_from;
begin
  perform private.require_admin_or_server();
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


ALTER FUNCTION "public"."admin_daily_suggestion_friends"("p_from" "date", "p_to" "date") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_daily_suggestion_friends"("p_from" "date", "p_to" "date") IS 'Admins only: requests sent from friend suggestions and suggestion friendships accepted, per Brisbane date, zeros for empty days. Counts only.';



CREATE OR REPLACE FUNCTION "public"."admin_feedback"() RETURNS TABLE("id" "uuid", "user_id" "uuid", "display_name" "text", "sent_at" timestamp with time zone, "enjoyment" integer, "ease" integer, "recommend" integer, "improvement" "text", "problem" "text")
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform private.require_admin();
  return query
    select sent.id, sent.user_id, sender.display_name, sent.sent_at,
           sent.enjoyment::integer, sent.ease::integer, sent.recommend::integer,
           sent.improvement, sent.problem
      from public.feedback as sent
      join public.profiles as sender on sender.id = sent.user_id
      order by sent.sent_at desc, sent.id desc
      limit 500;
end;
$$;


ALTER FUNCTION "public"."admin_feedback"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_feedback"() IS 'Admins only: the latest 500 feedback surveys, newest first, with who sent each. Never an email address.';



CREATE OR REPLACE FUNCTION "public"."admin_feedback_summary"() RETURNS TABLE("responses" integer, "enjoyment_count" integer, "ease_count" integer, "recommend_count" integer, "enjoyment_average" double precision, "ease_average" double precision, "recommend_average" double precision)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform private.require_admin_or_server();
  return query
    select count(*)::integer,
           count(sent.enjoyment)::integer,
           count(sent.ease)::integer,
           count(sent.recommend)::integer,
           avg(sent.enjoyment)::double precision,
           avg(sent.ease)::double precision,
           avg(sent.recommend)::double precision
      from public.feedback as sent;
end;
$$;


ALTER FUNCTION "public"."admin_feedback_summary"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_feedback_summary"() IS 'Admins only: how many feedback surveys have been sent, and each rating''s average over the people who answered it (null if nobody has).';



CREATE OR REPLACE FUNCTION "public"."admin_gif_comment_counts"("p_from" "date", "p_to" "date") RETURNS TABLE("day" "date", "gif_comments" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  first_day date := p_from;
begin
  perform private.require_admin_or_server();
  if p_to is null then
    raise exception 'An end date is needed' using errcode = '22023';
  end if;
  if first_day is null then
    select greatest(coalesce(least(min(gifs.created_at at time zone 'Australia/Brisbane')::date, p_to), p_to), p_to - 999)
      into first_day
      from (
        select comments.created_at from public.comments where comments.gif_id is not null
        union all
        select mix_comments.created_at from public.mix_comments where mix_comments.gif_id is not null
      ) as gifs;
  end if;
  if p_to < first_day or p_to - first_day > 3660 then
    raise exception 'The range must run forwards, over at most 3660 days' using errcode = '22023';
  end if;

  return query
    with
      gifs as (
        select comments.created_at from public.comments
          where comments.gif_id is not null
            and comments.created_at >= (first_day::timestamp at time zone 'Australia/Brisbane')
            and comments.created_at < ((p_to + 1)::timestamp at time zone 'Australia/Brisbane')
        union all
        select mix_comments.created_at from public.mix_comments
          where mix_comments.gif_id is not null
            and mix_comments.created_at >= (first_day::timestamp at time zone 'Australia/Brisbane')
            and mix_comments.created_at < ((p_to + 1)::timestamp at time zone 'Australia/Brisbane')
      ),
      per_day as (
        select (gifs.created_at at time zone 'Australia/Brisbane')::date as day, count(*)::integer as n
          from gifs
          group by 1
      )
    select dates.day::date, coalesce(per_day.n, 0)
      from generate_series(first_day, p_to, interval '1 day') as dates (day)
      left join per_day on per_day.day = dates.day::date
      order by dates.day;
end;
$$;


ALTER FUNCTION "public"."admin_gif_comment_counts"("p_from" "date", "p_to" "date") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_gif_comment_counts"("p_from" "date", "p_to" "date") IS 'Admins only: GIF comments and replies per Brisbane day (Feed and Midweek Mix together), counts only.';



CREATE OR REPLACE FUNCTION "public"."admin_gif_comment_total"() RETURNS TABLE("gif_comments" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform private.require_admin_or_server();
  return query
    select ((select count(*) from public.comments where comments.gif_id is not null)
          + (select count(*) from public.mix_comments where mix_comments.gif_id is not null))::integer;
end;
$$;


ALTER FUNCTION "public"."admin_gif_comment_total"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_gif_comment_total"() IS 'Admins only: every GIF comment and reply, Feed and Midweek Mix together, all time, as a count.';



CREATE OR REPLACE FUNCTION "public"."admin_golden_record_months"("p_today" "date") RETURNS TABLE("this_month" integer, "last_month" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  month_start date;
  last_month_start date;
begin
  perform private.require_admin_or_server();
  if p_today is null then
    raise exception 'A date is needed' using errcode = '22023';
  end if;
  month_start := date_trunc('month', p_today)::date;
  last_month_start := (month_start - interval '1 month')::date;

  return query
    select (count(*) filter (where given.day >= month_start))::integer,
           (count(*) filter (where given.day < month_start))::integer
      from (
        select (golden_records.first_given_at at time zone 'Australia/Brisbane')::date as day
          from public.golden_records
      ) as given
      where given.day >= last_month_start and given.day <= p_today;
end;
$$;


ALTER FUNCTION "public"."admin_golden_record_months"("p_today" "date") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_golden_record_months"("p_today" "date") IS 'Admins only: golden records this calendar month so far and in all of last month, by when each was first given. Counts only.';



CREATE OR REPLACE FUNCTION "public"."admin_golden_record_weeks"("p_latest" timestamp with time zone, "p_weeks" integer) RETURNS TABLE("reveal_at" timestamp with time zone, "eligible" integer, "gave" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
begin
  perform private.require_revealed_weeks(p_latest, p_weeks);

  return query
    with reveals as (
      select p_latest - back * interval '7 days' as at
        from generate_series(0, p_weeks - 1) as back
    ),
    connections as (
      select friendships.user_id as person, friendships.friend_id as other from public.friendships
      union
      select one.user_id, other.user_id
        from public.group_members as one
        join public.group_members as other on other.group_id = one.group_id and other.user_id <> one.user_id
    ),
    givers as (
      select given.reveal_at as at, given.user_id as person
        from public.golden_records as given
        join reveals on reveals.at = given.reveal_at
    ),
    able as (
      select reveals.at, connections.person
        from reveals
        join public.picks as pick on pick.reveal_at = reveals.at
        join connections on connections.other = pick.user_id
        join public.profiles as profile on profile.id = connections.person and profile.created_at <= reveals.at
      union
      select givers.at, givers.person from givers
    )
    select reveals.at,
           (select count(*) from able where able.at = reveals.at)::integer,
           (select count(*) from givers where givers.at = reveals.at)::integer
      from reveals
      order by reveals.at;
end;
$$;


ALTER FUNCTION "public"."admin_golden_record_weeks"("p_latest" timestamp with time zone, "p_weeks" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_golden_record_weeks"("p_latest" timestamp with time zone, "p_weeks" integer) IS 'Admins only: for each of the p_weeks reveals up to p_latest (which must have happened), how many people gave a golden record and how many could have. Counts only.';



CREATE OR REPLACE FUNCTION "public"."admin_mix_prompts"() RETURNS TABLE("prompt_id" "uuid", "opens_on" "date", "prompt" "text", "opens_at" timestamp with time zone, "closes_at" timestamp with time zone, "tracking" "text", "eligible" integer, "answers" integer, "opened" integer, "viewers_who_opened" integer, "views" integer, "listens" integer, "comments" integer, "commenters" integer, "spotify_opens" integer, "answers_day_1" integer, "answers_day_2" integer, "answers_day_3" integer, "answers_day_4" integer, "answers_final_6h" integer, "avg_views_per_answer" numeric, "avg_reach_percent" numeric)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  started timestamptz;
begin
  perform private.require_admin_or_server();
  select settings.mix_tracking_started_at into started from public.app_settings as settings limit 1;

  return query
    with connections as (
      select friends.user_id as person, friends.friend_id as other
        from public.friendships as friends
      union
      select mine.user_id, theirs.user_id
        from public.group_members as mine
        join public.group_members as theirs
          on theirs.group_id = mine.group_id and theirs.user_id <> mine.user_id
    ),
    openers as (
      select opens.prompt_id, opens.user_id from public.mix_opens as opens
      union
      select answered.prompt_id, answered.user_id from public.mix_answers as answered
    ),
    others_views as (
      select seen.user_id as viewer, answered.id as answer_id, answered.user_id as owner, answered.prompt_id
        from public.mix_views as seen
        join public.mix_answers as answered on answered.id = seen.answer_id
        where seen.user_id <> answered.user_id
    ),
    reach as (
      select answered.prompt_id,
             avg(
               100.0 * (
                 select count(*) from others_views
                   where others_views.answer_id = answered.id
                     and others_views.viewer in (select connections.other from connections where connections.person = answered.user_id)
               ) / nullif((select count(*) from connections where connections.person = answered.user_id), 0)
             ) as percent
        from public.mix_answers as answered
        group by answered.prompt_id
    ),
    figures as (
      select prompts.id,
             (select count(*) from public.mix_answers as answered where answered.prompt_id = prompts.id)::integer as answer_count,
             (select count(*) from others_views where others_views.prompt_id = prompts.id)::integer as view_count
        from public.mix_prompts as prompts
    )
    select prompts.id,
           prompts.opens_on,
           prompts.prompt,
           prompts.opens_at,
           prompts.closes_at,
           case
             when started is null or prompts.closes_at <= started then 'none'
             when prompts.opens_at < started then 'partial'
             else 'full'
           end,
           (select count(*) from public.profiles
             where profiles.created_at <= least(prompts.closes_at, now()))::integer,
           figures.answer_count,
           (select count(*) from openers where openers.prompt_id = prompts.id)::integer,
           (select count(*) from openers
             where openers.prompt_id = prompts.id
               and exists (select 1 from others_views
                             where others_views.prompt_id = prompts.id and others_views.viewer = openers.user_id))::integer,
           figures.view_count,
           (select count(*) from public.mix_listens as heard
             join public.mix_answers as answered on answered.id = heard.answer_id
             where answered.prompt_id = prompts.id)::integer,
           (select count(*) from public.mix_comments as said
             join public.mix_answers as answered on answered.id = said.answer_id
             where answered.prompt_id = prompts.id)::integer,
           (select count(distinct said.user_id) from public.mix_comments as said
             join public.mix_answers as answered on answered.id = said.answer_id
             where answered.prompt_id = prompts.id)::integer,
           (select coalesce(sum(tapped.opens), 0) from public.mix_spotify_open_days as tapped
             where tapped.prompt_id = prompts.id)::integer,
           (select count(*) from public.mix_answers as answered
             where answered.prompt_id = prompts.id
               and (answered.created_at at time zone 'Australia/Brisbane')::date - prompts.opens_on <= 0)::integer,
           (select count(*) from public.mix_answers as answered
             where answered.prompt_id = prompts.id
               and (answered.created_at at time zone 'Australia/Brisbane')::date - prompts.opens_on = 1)::integer,
           (select count(*) from public.mix_answers as answered
             where answered.prompt_id = prompts.id
               and (answered.created_at at time zone 'Australia/Brisbane')::date - prompts.opens_on = 2)::integer,
           (select count(*) from public.mix_answers as answered
             where answered.prompt_id = prompts.id
               and (answered.created_at at time zone 'Australia/Brisbane')::date - prompts.opens_on >= 3)::integer,
           (select count(*) from public.mix_answers as answered
             where answered.prompt_id = prompts.id
               and answered.created_at > prompts.closes_at - interval '6 hours')::integer,
           case when figures.answer_count = 0 then null
                else round(figures.view_count::numeric / figures.answer_count, 2) end,
           case when figures.answer_count = 0 then null
                else round(reach.percent, 1) end
      from public.mix_prompts as prompts
      join figures on figures.id = prompts.id
      left join reach on reach.prompt_id = prompts.id
      where prompts.confirmed and prompts.opens_at <= now()
      order by prompts.opens_at, prompts.id;
end;
$$;


ALTER FUNCTION "public"."admin_mix_prompts"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_mix_prompts"() IS 'Admins only: one row per opened Midweek Mix prompt with its counts and rates. Never songs, captions, comment text or who did what.';



CREATE OR REPLACE FUNCTION "public"."admin_mix_schedule"() RETURNS TABLE("opens_on" "date", "opens_at" timestamp with time zone, "closes_at" timestamp with time zone, "prompt" "text", "confirmed" boolean)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
begin
  perform private.require_admin();
  return query
    select weeks.tuesday,
           coalesce(prompts.opens_at, usual.opens_at),
           coalesce(prompts.closes_at, usual.closes_at),
           prompts.prompt,
           coalesce(prompts.confirmed, false)
      from (select private.mix_this_tuesday() + 7 * step as tuesday from generate_series(0, 8) as step) as weeks
      cross join lateral private.mix_week_times(weeks.tuesday) as usual
      left join public.mix_prompts as prompts on prompts.opens_on = weeks.tuesday
      order by weeks.tuesday;
end;
$$;


ALTER FUNCTION "public"."admin_mix_schedule"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_mix_schedule"() IS 'Admins only: this week''s Midweek Mix and the next 8, each with its times, its prompt (null if nobody has written one) and whether it''s confirmed.';



CREATE OR REPLACE FUNCTION "public"."admin_mix_timeline"("p_prompt_id" "uuid") RETURNS TABLE("hour" timestamp with time zone, "opens" integer, "answers" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
begin
  perform private.require_admin();

  return query
    with firsts as (
      select moments.user_id, min(moments.at_time) as at_time
        from (
          select opens.user_id, opens.opened_at as at_time
            from public.mix_opens as opens where opens.prompt_id = p_prompt_id
          union all
          select answered.user_id, answered.created_at
            from public.mix_answers as answered where answered.prompt_id = p_prompt_id
        ) as moments
        group by moments.user_id
    ),
    hours as (
      select generate_series(date_trunc('hour', prompts.opens_at), prompts.closes_at, interval '1 hour') as starts
        from public.mix_prompts as prompts
        where prompts.id = p_prompt_id and prompts.confirmed
    )
    select hours.starts,
           (select count(*) from firsts
             where firsts.at_time >= hours.starts and firsts.at_time < hours.starts + interval '1 hour')::integer,
           (select count(*) from public.mix_answers as answered
             where answered.prompt_id = p_prompt_id
               and answered.created_at >= hours.starts
               and answered.created_at < hours.starts + interval '1 hour')::integer
      from hours
      order by hours.starts;
end;
$$;


ALTER FUNCTION "public"."admin_mix_timeline"("p_prompt_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_mix_timeline"("p_prompt_id" "uuid") IS 'Admins only: a Midweek Mix prompt''s first opens and answers per hour, from opening to close.';



CREATE OR REPLACE FUNCTION "public"."admin_notification_stats"() RETURNS TABLE("people" integer, "confirmed" integer, "later" integer, "declined" integer, "no_answer" integer, "lost" integer, "devices_apple" integer, "devices_google" integer, "devices_other" integer, "off_reminder" integer, "off_reveal" integer, "off_friend_request" integer, "off_request_accepted" integer, "off_comment" integer, "off_mix" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
begin
  perform private.require_admin_or_server();
  return query
    with devices as (
      select device.user_id as person,
             count(*) filter (where device.endpoint ~ '^https://([a-z0-9-]+\.)*push\.apple\.com/') as apple,
             count(*) filter (where device.endpoint ~ '^https://fcm\.googleapis\.com/') as google,
             count(*) as every
        from public.push_subscriptions as device
        group by device.user_id
    ),
    accounts as (
      select devices.person is not null as has_device,
             coalesce(profile.preferences ->> 'notificationsAnswer', '') as answer,
             coalesce(devices.apple, 0) as apple,
             coalesce(devices.google, 0) as google,
             coalesce(devices.every, 0) as every,
             switches.reminder, switches.reveal, switches.friend_request,
             switches.request_accepted, switches.comment, switches.mix
        from public.profiles as profile
        left join devices on devices.person = profile.id
        left join public.notification_settings as switches on switches.user_id = profile.id
        where profile.name_confirmed
    )
    select count(*)::integer,
           (count(*) filter (where has_device))::integer,
           (count(*) filter (where not has_device and answer = 'later'))::integer,
           (count(*) filter (where not has_device and answer = 'declined'))::integer,
           (count(*) filter (where not has_device and answer not in ('later', 'declined')))::integer,
           (count(*) filter (where not has_device and answer = 'on'))::integer,
           coalesce(sum(apple), 0)::integer,
           coalesce(sum(google), 0)::integer,
           coalesce(sum(every - apple - google), 0)::integer,
           (count(*) filter (where has_device and not accounts.reminder))::integer,
           (count(*) filter (where has_device and not accounts.reveal))::integer,
           (count(*) filter (where has_device and not accounts.friend_request))::integer,
           (count(*) filter (where has_device and not accounts.request_accepted))::integer,
           (count(*) filter (where has_device and not accounts.comment))::integer,
           (count(*) filter (where has_device and not accounts.mix))::integer
      from accounts;
end;
$$;


ALTER FUNCTION "public"."admin_notification_stats"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_notification_stats"() IS 'Admins only: how many people have notifications on, what the rest answered, their devices by service, and the kinds switched off. Totals only, never who.';



CREATE OR REPLACE FUNCTION "public"."admin_pick_rate"("p_reveal_at" timestamp with time zone) RETURNS TABLE("eligible" integer, "picked" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
begin
  perform private.require_admin_or_server();
  return query
    select count(*)::integer,
           (count(*) filter (where exists (
             select 1 from public.picks
              where picks.user_id = profiles.id and picks.reveal_at = p_reveal_at
           )))::integer
      from public.profiles
      where profiles.created_at <= least(p_reveal_at, now());
end;
$$;


ALTER FUNCTION "public"."admin_pick_rate"("p_reveal_at" timestamp with time zone) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_pick_rate"("p_reveal_at" timestamp with time zone) IS 'Admins only: accounts eligible for a reveal and how many picked. Counts only, never who or what.';



CREATE OR REPLACE FUNCTION "public"."admin_playback_months"("p_today" "date") RETURNS TABLE("this_month" integer, "last_month" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  month_start date;
  last_month_start date;
begin
  perform private.require_admin_or_server();
  if p_today is null then
    raise exception 'A date is needed' using errcode = '22023';
  end if;
  month_start := date_trunc('month', p_today)::date;
  last_month_start := (month_start - interval '1 month')::date;

  return query
    select coalesce(sum(playback_days.plays) filter (where playback_days.day >= month_start), 0)::integer,
           coalesce(sum(playback_days.plays) filter (where playback_days.day < month_start), 0)::integer
      from public.playback_days
      where playback_days.day >= last_month_start and playback_days.day <= p_today;
end;
$$;


ALTER FUNCTION "public"."admin_playback_months"("p_today" "date") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_playback_months"("p_today" "date") IS 'Admins only: everyone''s preview plays this calendar month so far (up to p_today) and in the whole of last month.';



CREATE OR REPLACE FUNCTION "public"."admin_retention_weeks"("p_latest" timestamp with time zone, "p_weeks" integer) RETURNS TABLE("reveal_at" timestamp with time zone, "picked" integer, "previous_picked" integer, "picked_again" integer, "new_accounts" integer, "new_picked" integer, "opened" integer, "tracked_since" timestamp with time zone)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."admin_retention_weeks"("p_latest" timestamp with time zone, "p_weeks" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_retention_weeks"("p_latest" timestamp with time zone, "p_weeks" integer) IS 'Admins only: per revealed week, who picked, picked again, joined, picked first time and opened the reveal within 24 hours. Counts only, never who or what.';



CREATE OR REPLACE FUNCTION "public"."admin_save_mix_draft"("p_opens_on" "date", "p_prompt" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  current_prompt public.mix_prompts := private.mix_prompt_to_change(p_opens_on);
  words text := private.tidy_mix_prompt(p_prompt);
begin
  if current_prompt.confirmed then
    raise exception 'That week is already confirmed' using errcode = '55000';
  end if;
  if now() >= coalesce(current_prompt.closes_at, (select times.closes_at from private.mix_week_times(p_opens_on) as times)) then
    raise exception 'That week has closed' using errcode = '55000';
  end if;

  if words = '' then
    -- Never a prompt anyone has seen: only a draft gets this far.
    delete from public.mix_prompts where mix_prompts.id = current_prompt.id;
  elsif current_prompt.id is null then
    insert into public.mix_prompts (opens_on, prompt, confirmed) values (p_opens_on, words, false);
  else
    update public.mix_prompts set prompt = words where mix_prompts.id = current_prompt.id;
  end if;
end;
$$;


ALTER FUNCTION "public"."admin_save_mix_draft"("p_opens_on" "date", "p_prompt" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_save_mix_draft"("p_opens_on" "date", "p_prompt" "text") IS 'Admins only: saves a week''s draft prompt, or clears it if the words are blank. Refuses a date off the schedule or over 200 characters (22023), and a week that''s confirmed or has closed (55000).';



CREATE OR REPLACE FUNCTION "public"."admin_spotify_open_months"("p_today" "date") RETURNS TABLE("this_month" integer, "last_month" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  month_start date;
  last_month_start date;
begin
  perform private.require_admin_or_server();
  if p_today is null then
    raise exception 'A date is needed' using errcode = '22023';
  end if;
  month_start := date_trunc('month', p_today)::date;
  last_month_start := (month_start - interval '1 month')::date;

  return query
    select coalesce(sum(spotify_open_days.opens) filter (where spotify_open_days.day >= month_start), 0)::integer,
           coalesce(sum(spotify_open_days.opens) filter (where spotify_open_days.day < month_start), 0)::integer
      from public.spotify_open_days
      where spotify_open_days.day >= last_month_start and spotify_open_days.day <= p_today;
end;
$$;


ALTER FUNCTION "public"."admin_spotify_open_months"("p_today" "date") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_spotify_open_months"("p_today" "date") IS 'Admins only: everyone''s "Open in Spotify" taps this calendar month so far (up to p_today) and in the whole of last month.';



CREATE OR REPLACE FUNCTION "public"."admin_suggestion_friend_totals"() RETURNS TABLE("requests" integer, "accepted" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform private.require_admin_or_server();
  return query
    select count(*)::integer,
           (count(*) filter (where records.accepted_at is not null))::integer
      from public.suggestion_friend_requests as records;
end;
$$;


ALTER FUNCTION "public"."admin_suggestion_friend_totals"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_suggestion_friend_totals"() IS 'Admins only: all-time requests sent from friend suggestions, and how many were accepted. Counts only.';



CREATE OR REPLACE FUNCTION "public"."admin_timing_breakdown"("p_kind" "text", "p_since" timestamp with time zone) RETURNS TABLE("detail" "text", "samples" integer, "failures" integer, "p50" integer, "p90" integer, "p95" integer, "p99" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
begin
  perform private.require_admin_or_server();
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


ALTER FUNCTION "public"."admin_timing_breakdown"("p_kind" "text", "p_since" timestamp with time zone) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_timing_breakdown"("p_kind" "text", "p_since" timestamp with time zone) IS 'Admins only: one kind''s timings since a time, per detail (page or provider; null is its own row).';



CREATE OR REPLACE FUNCTION "public"."admin_timing_daily"("p_kind" "text", "p_from" "date", "p_to" "date") RETURNS TABLE("day" "date", "samples" integer, "failures" integer, "p50" integer, "p90" integer, "p95" integer, "p99" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
begin
  perform private.require_admin_or_server();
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


ALTER FUNCTION "public"."admin_timing_daily"("p_kind" "text", "p_from" "date", "p_to" "date") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_timing_daily"("p_kind" "text", "p_from" "date", "p_to" "date") IS 'Admins only: one kind''s timings per Brisbane date (samples, failures, rounded p50/p90/p95/p99), empty days included.';



CREATE OR REPLACE FUNCTION "public"."admin_timing_summary"("p_since" timestamp with time zone) RETURNS TABLE("kind" "text", "samples" integer, "failures" integer, "p50" integer, "p90" integer, "p95" integer, "p99" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
begin
  perform private.require_admin_or_server();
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


ALTER FUNCTION "public"."admin_timing_summary"("p_since" timestamp with time zone) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_timing_summary"("p_since" timestamp with time zone) IS 'Admins only: per timing kind since a time, successful samples, failures and rounded p50/p90/p95/p99.';



CREATE OR REPLACE FUNCTION "public"."admin_unconfirm_mix_prompt"("p_opens_on" "date") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  current_prompt public.mix_prompts := private.mix_prompt_to_change(p_opens_on);
begin
  if current_prompt.id is null or not current_prompt.confirmed then
    return; -- already a draft
  end if;
  if now() >= current_prompt.opens_at then
    raise exception 'That prompt has already opened' using errcode = '55000';
  end if;
  update public.mix_prompts set confirmed = false where mix_prompts.id = current_prompt.id;
end;
$$;


ALTER FUNCTION "public"."admin_unconfirm_mix_prompt"("p_opens_on" "date") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_unconfirm_mix_prompt"("p_opens_on" "date") IS 'Admins only: moves a confirmed prompt back to draft, keeping its words. Refuses one that has opened (55000) and a date off the schedule (22023).';



CREATE OR REPLACE FUNCTION "public"."admin_usage_heatmap"("p_from" "date", "p_to" "date") RETURNS TABLE("weekday" integer, "hour" integer, "visitors" integer, "pickers" integer, "mix_answerers" integer, "visits_since" "date")
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."admin_usage_heatmap"("p_from" "date", "p_to" "date") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_usage_heatmap"("p_from" "date", "p_to" "date") IS 'Admins only: how many different people visited, first saved a pick (revealed weeks only) or answered the Midweek Mix, by Brisbane weekday and hour. Counts only, never who or what.';



CREATE OR REPLACE FUNCTION "public"."admin_user_totals"() RETURNS TABLE("total_users" integer, "new_users_7d" integer, "new_users_30d" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
begin
  perform private.require_admin_or_server();
  return query
    select count(*)::integer,
           (count(*) filter (where profiles.created_at >= now() - interval '7 days'))::integer,
           (count(*) filter (where profiles.created_at >= now() - interval '30 days'))::integer
      from public.profiles;
end;
$$;


ALTER FUNCTION "public"."admin_user_totals"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_user_totals"() IS 'Admins only: every account, and those created in the last 7 and 30 days.';



CREATE OR REPLACE FUNCTION "public"."admin_users"("p_latest" timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS TABLE("user_id" "uuid", "display_name" "text", "sign_up_method" "text", "created_at" timestamp with time zone, "last_seen_at" timestamp with time zone, "activity_score" numeric, "visits_7d" integer, "visits_30d" integer, "friends" integer, "groups" integer, "picks" integer, "likes" integer, "comments" integer, "golden_given" integer, "golden_received" integer, "playbacks" integer, "spotify_opens" integer, "mix_answers" integer, "mix_listens" integer, "eligible_reveals" integer, "eligible_picked" integer, "recent_reveals" integer, "recent_picked" integer, "streak" integer, "first_reveal_picked" boolean, "tracked_picks" integer, "tracked_opened" integer, "reveals_since_pick" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  today date := (now() at time zone 'Australia/Brisbane')::date;
  tracking_started timestamptz;
begin
  perform private.require_admin();
  if p_latest > now() then
    raise exception 'Retention is only worked out for reveals that have happened' using errcode = '22023';
  end if;
  select settings.reveal_tracking_started_at into tracking_started from public.app_settings as settings limit 1;

  return query
    with eligibility as (
      select person.id as person,
             person.created_at as joined_at,
             case
               when person.created_at <= p_latest
                 then floor(extract(epoch from (p_latest - person.created_at)) / extract(epoch from interval '7 days'))::integer + 1
               else 0
             end as reveals
        from public.profiles as person
        where p_latest is not null
    ),
    -- Each pick for a reveal its picker was eligible for, and how many
    -- reveals ago that was (0 is p_latest).
    eligible_picks as (
      select pick.user_id as person,
             pick.reveal_at as picked_for,
             (extract(epoch from (p_latest - pick.reveal_at)) / extract(epoch from interval '7 days'))::integer as weeks_ago
        from public.picks as pick
        join eligibility on eligibility.person = pick.user_id
        where pick.reveal_at between eligibility.joined_at and p_latest
          and extract(epoch from (p_latest - pick.reveal_at)) % extract(epoch from interval '7 days') = 0
    ),
    picked as (
      select eligible_picks.person,
             count(*)::integer as total,
             (count(*) filter (where eligible_picks.weeks_ago < 4))::integer as recent,
             min(eligible_picks.weeks_ago) as last_weeks_ago,
             max(eligible_picks.weeks_ago) as first_weeks_ago,
             (count(*) filter (where tracking.counts))::integer as tracked,
             (count(*) filter (where tracking.counts and seen.opened_at <= eligible_picks.picked_for + interval '24 hours'))::integer as opened
        from eligible_picks
        cross join lateral (
          select eligible_picks.picked_for >= tracking_started
                 and eligible_picks.picked_for + interval '24 hours' <= now() as counts
        ) as tracking
        left join public.reveal_opens as seen
          on seen.user_id = eligible_picks.person and seen.reveal_at = eligible_picks.picked_for
        group by eligible_picks.person
    ),
    streaks as (
      select counted.user_id as person, counted.streak as weeks
        from public.pick_streaks((select array_agg(eligibility.person) from eligibility), p_latest) as counted
    )
    select profiles.id,
           profiles.display_name,
           coalesce(users.raw_app_meta_data ->> 'provider', 'email'),
           profiles.created_at,
           activity.last_seen_at,
           profiles.activity_score::numeric,
           coalesce(activity.visits_7d, 0)::integer,
           coalesce(activity.visits_30d, 0)::integer,
           (select count(*) from public.friendships where friendships.user_id = profiles.id)::integer,
           (select count(*) from public.group_members where group_members.user_id = profiles.id)::integer,
           -- Revealed weeks only, so this never shows who's picked for the next one.
           (select count(*) from public.picks as pick
             where pick.user_id = profiles.id and pick.reveal_at <= now())::integer,
           (select count(*) from public.likes as liked where liked.user_id = profiles.id)::integer,
           (select count(*) from public.comments as written where written.user_id = profiles.id)::integer,
           (select count(*) from public.golden_records as given where given.user_id = profiles.id)::integer,
           (select count(*) from public.golden_records as received
             join public.picks as pick on pick.id = received.pick_id
             where pick.user_id = profiles.id)::integer,
           (select coalesce(sum(played.plays), 0) from public.playback_days as played
             where played.user_id = profiles.id)::integer,
           (select coalesce(sum(opened.opens), 0) from public.spotify_open_days as opened
             where opened.user_id = profiles.id)::integer,
           (select count(*) from public.mix_answers as answered where answered.user_id = profiles.id)::integer,
           (select count(*) from public.mix_listens as heard where heard.user_id = profiles.id)::integer,
           -- Without p_latest nobody has an eligibility row, so these are null.
           eligibility.reveals,
           case when eligibility.reveals is not null then coalesce(picked.total, 0) end,
           least(eligibility.reveals, case when eligibility.reveals is not null then 4 end),
           case when eligibility.reveals is not null then coalesce(picked.recent, 0) end,
           case when eligibility.reveals is not null then coalesce(streaks.weeks, 0) end,
           case when eligibility.reveals > 0 then coalesce(picked.first_weeks_ago = eligibility.reveals - 1, false) end,
           case when eligibility.reveals is not null then coalesce(picked.tracked, 0) end,
           case when eligibility.reveals is not null then coalesce(picked.opened, 0) end,
           picked.last_weeks_ago
      from public.profiles
      left join auth.users on users.id = profiles.id
      left join eligibility on eligibility.person = profiles.id
      left join picked on picked.person = profiles.id
      left join streaks on streaks.person = profiles.id
      left join lateral (
        select max(activity_days.last_seen_at) as last_seen_at,
               sum(activity_days.visits) filter (where activity_days.day > today - 7) as visits_7d,
               sum(activity_days.visits) filter (where activity_days.day > today - 30) as visits_30d
          from public.activity_days
          where activity_days.user_id = profiles.id
      ) as activity on true
      order by profiles.created_at desc, profiles.id;
end;
$$;


ALTER FUNCTION "public"."admin_users"("p_latest" timestamp with time zone) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_users"("p_latest" timestamp with time zone) IS 'Admins only: one row per account with sign-up method, dates, activity score, counts, and retention over the weekly reveals up to p_latest, which must have happened (null without it). Never email addresses or songs, or who has picked for the upcoming reveal.';



CREATE OR REPLACE FUNCTION "public"."agent_add_messages"("p_chat_id" "uuid", "p_answer_id" "uuid", "p_messages" "jsonb") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
declare
  last_position integer;
begin
  -- Held until the end, so the chat can't be deleted or taken over meanwhile.
  perform 1 from public.agent_chats as chat where chat.id = p_chat_id and chat.answer_id = p_answer_id for update;
  if not found then
    raise exception 'That answer isn''t the chat''s current one' using errcode = '55000';
  end if;

  if pg_catalog.jsonb_typeof(p_messages) is distinct from 'array' or exists (
    select 1
      from pg_catalog.jsonb_array_elements(p_messages) as given(message)
      where coalesce(given.message ->> 'role', '') not in ('user', 'assistant')
         or pg_catalog.jsonb_typeof(given.message -> 'content') is distinct from 'array'
         or coalesce(given.message ->> 'microdollars', '0') !~ '^\d{1,15}$'
  ) then
    raise exception 'Those aren''t messages' using errcode = '22023';
  end if;

  select coalesce(max(message.position), 0) into last_position
    from public.agent_messages as message where message.chat_id = p_chat_id;
  insert into public.agent_messages (chat_id, position, role, content, microdollars)
    select p_chat_id, last_position + given.place::integer, given.message ->> 'role', given.message -> 'content',
           (given.message ->> 'microdollars')::bigint
      from pg_catalog.jsonb_array_elements(p_messages) with ordinality as given(message, place);
  update public.agent_chats as chat set last_message_at = now() where chat.id = p_chat_id;
end;
$_$;


ALTER FUNCTION "public"."agent_add_messages"("p_chat_id" "uuid", "p_answer_id" "uuid", "p_messages" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_add_messages"("p_chat_id" "uuid", "p_answer_id" "uuid", "p_messages" "jsonb") IS 'The app''s server only: adds these messages ({role, content, microdollars}) to the chat in order, all or none. Refuses 55000 once the answer is no longer the chat''s current one.';



CREATE OR REPLACE FUNCTION "public"."agent_delete_chat"("p_chat_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform private.require_admin();
  delete from public.agent_chats as chat where chat.id = p_chat_id and chat.started_by = (select auth.uid());
  if not found then
    raise exception 'Only whoever started a chat can delete it' using errcode = '42501';
  end if;
end;
$$;


ALTER FUNCTION "public"."agent_delete_chat"("p_chat_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_delete_chat"("p_chat_id" "uuid") IS 'Admins: deletes a chat you started, with its messages. Its plans stay. 42501 for anyone else''s, or one that doesn''t exist.';



CREATE OR REPLACE FUNCTION "public"."agent_delete_plan"("p_plan_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform private.require_admin();
  delete from public.agent_plans as saved where saved.id = p_plan_id and saved.asked_by = (select auth.uid());
  if not found then
    raise exception 'Only whoever asked for a plan can delete it' using errcode = '42501';
  end if;
end;
$$;


ALTER FUNCTION "public"."agent_delete_plan"("p_plan_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_delete_plan"("p_plan_id" "uuid") IS 'Admins: deletes a plan you asked for. 42501 for anyone else''s, or one that doesn''t exist.';



CREATE OR REPLACE FUNCTION "public"."agent_finish_answer"("p_chat_id" "uuid", "p_answer_id" "uuid") RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  update public.agent_chats as chat
    set answer_id = null, answer_started_at = null
    where chat.id = p_chat_id and chat.answer_id = p_answer_id;
$$;


ALTER FUNCTION "public"."agent_finish_answer"("p_chat_id" "uuid", "p_answer_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_finish_answer"("p_chat_id" "uuid", "p_answer_id" "uuid") IS 'The app''s server only: this answer has ended, so the chat can be asked something else. Does nothing if it''s no longer the current one.';



CREATE OR REPLACE FUNCTION "public"."agent_import_report"("p_reveal_date" "date", "p_published_at" timestamp with time zone, "p_figures" "jsonb", "p_words" "jsonb", "p_recommendations" "jsonb") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."agent_import_report"("p_reveal_date" "date", "p_published_at" timestamp with time zone, "p_figures" "jsonb", "p_words" "jsonb", "p_recommendations" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_import_report"("p_reveal_date" "date", "p_published_at" timestamp with time zone, "p_figures" "jsonb", "p_words" "jsonb", "p_recommendations" "jsonb") IS 'The app''s server only: adds a report written before Radia Agents, with its recommendations (each may have a status and a note). Changes nothing if that reveal has a report.';



CREATE OR REPLACE FUNCTION "public"."agent_join_days"() RETURNS TABLE("day" "date", "accounts" integer)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select (person.created_at at time zone 'Australia/Brisbane')::date, count(*)::integer
    from public.profiles as person
    group by 1
    order by 1;
$$;


ALTER FUNCTION "public"."agent_join_days"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_join_days"() IS 'The app''s server only: how many accounts joined on each Brisbane day anyone did, oldest first. It stands in for admin_users(), which holds names, when no admin is logged in.';



CREATE OR REPLACE FUNCTION "public"."agent_list_chats"() RETURNS TABLE("id" "uuid", "title" "text", "started_by" "uuid", "started_by_name" "text", "last_message_at" timestamp with time zone, "answering" boolean)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform private.require_admin_or_server();
  return query
    select chat.id, chat.title, chat.started_by, person.display_name, chat.last_message_at,
           private.agent_still_answering(chat.answer_started_at)
      from public.agent_chats as chat
      left join public.profiles as person on person.id = chat.started_by
      order by chat.last_message_at desc, chat.id
      limit 100;
end;
$$;


ALTER FUNCTION "public"."agent_list_chats"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_list_chats"() IS 'Admins and the server: the latest 100 chats, newest activity first, and whether each is being answered. No name once an account is gone.';



CREATE OR REPLACE FUNCTION "public"."agent_list_plans"() RETURNS TABLE("id" "uuid", "title" "text", "plan" "text", "chat_id" "uuid", "asked_by" "uuid", "asked_by_name" "text", "updated_at" timestamp with time zone)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform private.require_admin_or_server();
  return query
    select saved.id, saved.title, saved.plan, saved.chat_id, saved.asked_by, person.display_name, saved.updated_at
      from public.agent_plans as saved
      left join public.profiles as person on person.id = saved.asked_by
      order by saved.updated_at desc, saved.id;
end;
$$;


ALTER FUNCTION "public"."agent_list_plans"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_list_plans"() IS 'Admins and the server: every saved plan, the latest change first.';



CREATE OR REPLACE FUNCTION "public"."agent_list_recommendations"("p_reveal_date" "date") RETURNS TABLE("id" "uuid", "reveal_date" "date", "place" integer, "title" "text", "what" "text", "evidence" "text", "measure" "text", "check_on" "date", "area" "text", "effort" "text", "confidence" "text", "status" "text", "note" "text", "decided_by_name" "text", "decided_at" timestamp with time zone)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."agent_list_recommendations"("p_reveal_date" "date") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_list_recommendations"("p_reveal_date" "date") IS 'Admins and the server: a report''s recommendations in order, or every report''s without a date. No name once whoever marked one is gone.';



CREATE OR REPLACE FUNCTION "public"."agent_list_reports"() RETURNS TABLE("reveal_date" "date", "status" "text", "headline" "text", "origin" "text", "published_at" timestamp with time zone, "problem" "text")
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform private.require_admin_or_server();
  return query
    select report.reveal_date, report.status, report.words ->> 'headline', report.origin, report.published_at, private.agent_report_problem(report)
      from public.agent_reports as report
      order by report.reveal_date desc;
end;
$$;


ALTER FUNCTION "public"."agent_list_reports"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_list_reports"() IS 'Admins and the server: every weekly report, newest first. One being written has a problem only while no run is under way.';



CREATE OR REPLACE FUNCTION "public"."agent_mark_recommendation"("p_id" "uuid", "p_status" "text", "p_note" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."agent_mark_recommendation"("p_id" "uuid", "p_status" "text", "p_note" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_mark_recommendation"("p_id" "uuid", "p_status" "text", "p_note" "text") IS 'Admins: marks a recommendation as open, done or dropped, with a note. The last one counts. Refuses 22023 (status or note) and P0002 (no such one).';



CREATE OR REPLACE FUNCTION "public"."agent_month_spending"() RETURNS TABLE("chat_microdollars" bigint, "report_microdollars" bigint)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform private.require_admin_or_server();
  return query select totals.chat, totals.report from private.agent_month_totals() as totals;
end;
$$;


ALTER FUNCTION "public"."agent_month_spending"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_month_spending"() IS 'Admins and the server: this calendar month''s spending on chat and on reports, Brisbane time, in millionths of a US dollar.';



CREATE OR REPLACE FUNCTION "public"."agent_publish_report"("p_report_id" "uuid", "p_run_id" "uuid", "p_words" "jsonb") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."agent_publish_report"("p_report_id" "uuid", "p_run_id" "uuid", "p_words" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_publish_report"("p_report_id" "uuid", "p_run_id" "uuid", "p_words" "jsonb") IS 'The app''s server only: publishes a report and makes its actions recommendations, all or none. What was said with Claude isn''t kept. Refuses 55000 once the run isn''t the current one.';



CREATE OR REPLACE FUNCTION "public"."agent_purge_chats"() RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  delete from public.agent_chats as chat
    where chat.last_message_at < now() - interval '90 days'
      and not private.agent_still_answering(chat.answer_started_at);
$$;


ALTER FUNCTION "public"."agent_purge_chats"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_purge_chats"() IS 'The app''s server and nightly Cron only: deletes chats with no message for 90 days. Their plans stay.';



CREATE OR REPLACE FUNCTION "public"."agent_query"("p_sql" "text") RETURNS TABLE("rows" "jsonb", "truncated" boolean, "problem" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    SET "statement_timeout" TO '10s'
    AS $_$
declare
  query text := pg_catalog.btrim(coalesce(p_sql, ''), E' \t\r\n');
  outside text;
begin
  perform private.require_admin_or_server();

  if pg_catalog.right(query, 1) = ';' then
    query := pg_catalog.rtrim(pg_catalog.left(query, -1), E' \t\r\n');
  end if;
  if query !~* '^(select|with)\y' then
    raise exception 'Only a single select is allowed' using errcode = '22023';
  end if;
  if pg_catalog.length(query) > 10000 then
    raise exception 'That query is too long' using errcode = '22023';
  end if;

  -- Each piece of quoted text becomes a lone quote mark.
  outside := pg_catalog.regexp_replace(query, '''[^'']*''|"[^"]*"', '''', 'g');
  if outside ~ ';' then
    raise exception 'Only one statement at a time' using errcode = '22023';
  end if;
  if outside ~ '--|/\*|\$|\\|"' or outside ~* '(^|[^a-z0-9_])(e|u&)''' then
    raise exception 'Comments, dollar quotes and escaped text aren''t allowed: use plain quotes' using errcode = '22023';
  end if;

  return query select answer.rows, answer.truncated, answer.problem from private.agent_run_query(query) as answer;
end;
$_$;


ALTER FUNCTION "public"."agent_query"("p_sql" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_query"("p_sql" "text") IS 'Admins and the server: runs one select on the reporting views, as radia_agent, for 10 seconds at most. Gives at most 200 rows, and whether there were more, or what was wrong with the query (problem), which is never raised as an error because Postgres would log the query with it.';



CREATE OR REPLACE FUNCTION "public"."agent_read_chat"("p_chat_id" "uuid") RETURNS TABLE("position" integer, "role" "text", "content" "jsonb", "asked_by_name" "text", "microdollars" bigint, "created_at" timestamp with time zone)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform private.require_admin_or_server();
  return query
    select message.position, message.role, message.content, person.display_name, message.microdollars, message.created_at
      from public.agent_messages as message
      left join public.profiles as person on person.id = message.asked_by
      where message.chat_id = p_chat_id
      order by message.position;
end;
$$;


ALTER FUNCTION "public"."agent_read_chat"("p_chat_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_read_chat"("p_chat_id" "uuid") IS 'Admins and the server: a chat''s messages in order, with who asked each question. None for a chat that doesn''t exist.';



CREATE OR REPLACE FUNCTION "public"."agent_read_pull_request"("p_number" integer) RETURNS TABLE("number" integer, "title" "text", "author" "text", "state" "text", "labels" "text"[], "opened_at" timestamp with time zone, "merged_at" timestamp with time zone, "description" "text")
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform private.require_admin_or_server();
  return query
    select pull.number, pull.title, pull.author, pull.state, pull.labels, pull.opened_at, pull.merged_at, pull.description
      from public.agent_pull_requests as pull
      where pull.number = p_number;
end;
$$;


ALTER FUNCTION "public"."agent_read_pull_request"("p_number" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_read_pull_request"("p_number" integer) IS 'Admins and the server: one pull request, with its description.';



CREATE OR REPLACE FUNCTION "public"."agent_read_report"("p_reveal_date" "date") RETURNS TABLE("reveal_date" "date", "status" "text", "origin" "text", "figures" "jsonb", "words" "jsonb", "microdollars" bigint, "published_at" timestamp with time zone, "problem" "text")
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."agent_read_report"("p_reveal_date" "date") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_read_report"("p_reveal_date" "date") IS 'Admins and the server: the report for a reveal, or the latest published one without a date. None if there isn''t one.';



CREATE OR REPLACE FUNCTION "public"."agent_report_failed"("p_report_id" "uuid", "p_run_id" "uuid", "p_problem" "text") RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  update public.agent_reports as report
    set failed_tries = report.failed_tries + 1,
        status = case when report.failed_tries + 1 >= 3 then 'failed' else 'writing' end,
        problem = left(p_problem, 500),
        run_id = null,
        run_started_at = null
    where report.id = p_report_id and report.run_id = p_run_id;
$$;


ALTER FUNCTION "public"."agent_report_failed"("p_report_id" "uuid", "p_run_id" "uuid", "p_problem" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_report_failed"("p_report_id" "uuid", "p_run_id" "uuid", "p_problem" "text") IS 'The app''s server only: this try failed, so another may start; the third marks the report as failed. Does nothing once the run isn''t the current one.';



CREATE OR REPLACE FUNCTION "public"."agent_save_plan"("p_chat_id" "uuid", "p_asked_by" "uuid", "p_plan_id" "uuid", "p_title" "text", "p_plan" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  saved_id uuid;
begin
  if not exists (select 1 from public.admins as person where person.user_id = p_asked_by) then
    raise exception 'Only an admin can ask for a plan' using errcode = '42501';
  end if;
  if coalesce(pg_catalog.char_length(p_title), 0) not between 1 and 100
     or coalesce(pg_catalog.char_length(p_plan), 0) not between 1 and 20000 then
    raise exception 'A plan needs a title of 1 to 100 characters and a text of 1 to 20,000' using errcode = '22023';
  end if;
  perform 1 from public.agent_chats as chat where chat.id = p_chat_id for key share;
  if not found then
    raise exception 'There''s no such chat' using errcode = 'P0002';
  end if;

  if p_plan_id is null then
    insert into public.agent_plans (title, plan, chat_id, asked_by)
      values (p_title, p_plan, p_chat_id, p_asked_by)
      returning id into saved_id;
  else
    -- It still belongs to whoever first asked for it.
    update public.agent_plans as saved
      set title = p_title, plan = p_plan, updated_at = now()
      where saved.id = p_plan_id and saved.chat_id = p_chat_id
      returning saved.id into saved_id;
    if saved_id is null then
      raise exception 'There''s no such plan in that chat' using errcode = 'P0002';
    end if;
  end if;
  return saved_id;
end;
$$;


ALTER FUNCTION "public"."agent_save_plan"("p_chat_id" "uuid", "p_asked_by" "uuid", "p_plan_id" "uuid", "p_title" "text", "p_plan" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_save_plan"("p_chat_id" "uuid", "p_asked_by" "uuid", "p_plan_id" "uuid", "p_title" "text", "p_plan" "text") IS 'The app''s server only: saves a plan from a chat for the admin who asked, or replaces one from the same chat. P0002 for a plan that isn''t from it.';



CREATE OR REPLACE FUNCTION "public"."agent_save_report_step"("p_report_id" "uuid", "p_run_id" "uuid", "p_figures" "jsonb", "p_messages" "jsonb", "p_microdollars" bigint) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."agent_save_report_step"("p_report_id" "uuid", "p_run_id" "uuid", "p_figures" "jsonb", "p_messages" "jsonb", "p_microdollars" bigint) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_save_report_step"("p_report_id" "uuid", "p_run_id" "uuid", "p_figures" "jsonb", "p_messages" "jsonb", "p_microdollars" bigint) IS 'The app''s server only: saves the figures (if given), adds messages in Claude''s format, and adds to what it has cost. Refuses 55000 once the run isn''t the current one.';



CREATE OR REPLACE FUNCTION "public"."agent_save_sync"("p_pull_requests" "jsonb", "p_remove" integer[], "p_read_at" timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  -- Never later than now, or a wrong clock could block the syncs after it.
  read_at constant timestamptz := least(coalesce(p_read_at, now()), now());
begin
  -- One sync at a time, so two can't wait on each other's rows.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('radia-agent-sync'));

  -- A sync that began reading before the last one saved has older news, so
  -- it's ignored: it could bring back one that has closed since.
  if read_at < (select sync.last_read_at from private.agent_sync as sync) then
    return;
  end if;

  begin
    insert into public.agent_pull_requests as kept
      (number, title, description, author, labels, state, opened_at, merged_at, updated_at)
    select distinct on (given.number)
           given.number, given.title, given.description, given.author, coalesce(given.labels, '{}'),
           given.state, given.opened_at, given.merged_at, given.updated_at
      from pg_catalog.jsonb_to_recordset(coalesce(p_pull_requests, '[]'::jsonb)) as given(
        number integer, title text, description text, author text, labels text[], state text,
        opened_at timestamptz, merged_at timestamptz, updated_at timestamptz)
      order by given.number, given.updated_at desc
    on conflict (number) do update
      set title = excluded.title, description = excluded.description, author = excluded.author,
          labels = excluded.labels, state = excluded.state, opened_at = excluded.opened_at,
          merged_at = excluded.merged_at, updated_at = excluded.updated_at
      -- A slower sync never puts back an older copy.
      where excluded.updated_at >= kept.updated_at;

    delete from public.agent_pull_requests as gone where gone.number = any (coalesce(p_remove, '{}'));
  exception when others then
    -- Postgres's own message can quote the pull request, and would be logged.
    raise exception 'The pull requests couldn''t be saved' using errcode = sqlstate;
  end;

  update private.agent_sync set last_synced_at = now(), last_read_at = read_at where id;
end;
$$;


ALTER FUNCTION "public"."agent_save_sync"("p_pull_requests" "jsonb", "p_remove" integer[], "p_read_at" timestamp with time zone) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_save_sync"("p_pull_requests" "jsonb", "p_remove" integer[], "p_read_at" timestamp with time zone) IS 'The app''s server only: adds or updates these pull requests, removes the numbers in p_remove, and records that the sync worked. Does nothing if a sync that began reading GitHub after p_read_at has already saved.';



CREATE OR REPLACE FUNCTION "public"."agent_search_pull_requests"("p_words" "text", "p_state" "text", "p_from" "date", "p_to" "date") RETURNS TABLE("number" integer, "title" "text", "author" "text", "state" "text", "labels" "text"[], "opened_at" timestamp with time zone, "merged_at" timestamp with time zone)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform private.require_admin_or_server();
  return query
    select pull.number, pull.title, pull.author, pull.state, pull.labels, pull.opened_at, pull.merged_at
      from public.agent_pull_requests as pull
      where (p_state is null or pull.state = p_state)
        and (p_from is null or (pull.opened_at at time zone 'Australia/Brisbane')::date >= p_from)
        and (p_to is null or (pull.opened_at at time zone 'Australia/Brisbane')::date <= p_to)
        -- Every word must start a word somewhere in the title, description or
        -- labels ("record" finds "records", "7" doesn't find "17"). Each mark
        -- in it is escaped, so it's plain text.
        and not exists (
          select 1
            from pg_catalog.regexp_split_to_table(pg_catalog.lower(coalesce(p_words, '')), '\s+') as wanted(word)
            where wanted.word <> ''
              and pg_catalog.lower(pg_catalog.concat_ws(' ', pull.title, pull.description, pg_catalog.array_to_string(pull.labels, ' ')))
                !~ ((case when wanted.word ~ '^[[:alnum:]]' then '(^|[^[:alnum:]])' else '' end)
                    || pg_catalog.regexp_replace(wanted.word, '([^[:alnum:]])', '\\\1', 'g')))
      order by pull.opened_at desc, pull.number desc
      limit 20;
end;
$$;


ALTER FUNCTION "public"."agent_search_pull_requests"("p_words" "text", "p_state" "text", "p_from" "date", "p_to" "date") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_search_pull_requests"("p_words" "text", "p_state" "text", "p_from" "date", "p_to" "date") IS 'Admins and the server: the latest 20 pull requests with all these words, in this state, opened between these Brisbane dates (both included). Null means any. Without descriptions.';



CREATE OR REPLACE FUNCTION "public"."agent_set_aside"("p_purpose" "text", "p_model" "text", "p_max_microdollars" bigint) RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  -- The same as AGENT_MONTHLY_LIMIT_USD and AGENT_REPORT_RESERVE_USD in
  -- src/config.ts (the database rules check that they are).
  month_limit constant bigint := 10000000;
  kept_for_reports constant bigint := 3000000;
  spent record;
  new_id uuid;
begin
  if p_purpose is null or p_purpose not in ('chat', 'report') or p_model is null
     or p_max_microdollars is null or p_max_microdollars <= 0 then
    raise exception 'That isn''t a call that can be paid for' using errcode = '22023';
  end if;

  -- One at a time, so two calls can't both take the last of the money.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('radia-agent-spending'));
  select totals.chat, totals.report into spent from private.agent_month_totals() as totals;

  if spent.chat + spent.report + p_max_microdollars > month_limit
     or (p_purpose = 'chat' and spent.chat + p_max_microdollars > month_limit - kept_for_reports) then
    return null;
  end if;

  insert into public.agent_spending (purpose, model, microdollars)
    values (p_purpose, p_model, p_max_microdollars)
    returning id into new_id;
  return new_id;
end;
$$;


ALTER FUNCTION "public"."agent_set_aside"("p_purpose" "text", "p_model" "text", "p_max_microdollars" bigint) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_set_aside"("p_purpose" "text", "p_model" "text", "p_max_microdollars" bigint) IS 'The app''s server only: sets aside the most a Claude call could cost, before it''s made. Null when that would pass the month''s limit, or chat''s share of it.';



CREATE OR REPLACE FUNCTION "public"."agent_settle"("p_id" "uuid", "p_microdollars" bigint) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  update public.agent_spending as spent
    set microdollars = p_microdollars, settled_at = now()
    where spent.id = p_id;
  if not found then
    raise exception 'There''s no such call' using errcode = 'P0002';
  end if;
end;
$$;


ALTER FUNCTION "public"."agent_settle"("p_id" "uuid", "p_microdollars" bigint) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_settle"("p_id" "uuid", "p_microdollars" bigint) IS 'The app''s server only: replaces what was set aside for a call with what it cost.';



CREATE OR REPLACE FUNCTION "public"."agent_start_answer"("p_chat_id" "uuid", "p_asked_by" "uuid", "p_title" "text", "p_content" "jsonb") RETURNS TABLE("chat_id" "uuid", "answer_id" "uuid")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  chat public.agent_chats;
  new_answer constant uuid := pg_catalog.gen_random_uuid();
begin
  if not exists (select 1 from public.admins as person where person.user_id = p_asked_by) then
    raise exception 'Only an admin can ask' using errcode = '42501';
  end if;
  if coalesce(pg_catalog.jsonb_typeof(p_content), 'array') <> 'array' or (p_chat_id is null and p_content is null) then
    raise exception 'That isn''t a question' using errcode = '22023';
  end if;

  if p_chat_id is null then
    if coalesce(pg_catalog.char_length(p_title), 0) not between 1 and 80 then
      raise exception 'A chat needs a title of 1 to 80 characters' using errcode = '22023';
    end if;
    insert into public.agent_chats (title, started_by) values (p_title, p_asked_by) returning * into chat;
  else
    -- Held until the end, so of two questions at once only one goes through.
    select * into chat from public.agent_chats as one where one.id = p_chat_id for update;
    if not found then
      raise exception 'There''s no such chat' using errcode = 'P0002';
    end if;
    if private.agent_still_answering(chat.answer_started_at) then
      raise exception 'The chat is being answered' using errcode = '55006';
    end if;
  end if;

  if p_content is not null then
    insert into public.agent_messages (chat_id, position, role, content, asked_by)
      select chat.id, coalesce(max(message.position), 0) + 1, 'user', p_content, p_asked_by
        from public.agent_messages as message
        where message.chat_id = chat.id;
  end if;
  update public.agent_chats as one
    set answer_id = new_answer,
        answer_started_at = now(),
        last_message_at = case when p_content is null then one.last_message_at else now() end
    where one.id = chat.id;

  return query select chat.id, new_answer;
end;
$$;


ALTER FUNCTION "public"."agent_start_answer"("p_chat_id" "uuid", "p_asked_by" "uuid", "p_title" "text", "p_content" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_start_answer"("p_chat_id" "uuid", "p_asked_by" "uuid", "p_title" "text", "p_content" "jsonb") IS 'The app''s server only: saves an admin''s question and makes this answer the chat''s current one. A null chat starts a new one; null content carries on without a question. Refuses 42501 (not an admin), 55006 (being answered) and P0002 (no such chat).';



CREATE OR REPLACE FUNCTION "public"."agent_start_report"("p_reveal_at" timestamp with time zone, "p_origin" "text", "p_again" boolean) RETURNS TABLE("report_id" "uuid", "run_id" "uuid", "figures" "jsonb", "messages" "jsonb", "microdollars" bigint)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."agent_start_report"("p_reveal_at" timestamp with time zone, "p_origin" "text", "p_again" boolean) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_start_report"("p_reveal_at" timestamp with time zone, "p_origin" "text", "p_again" boolean) IS 'The app''s server only: starts the report for a reveal, or carries on from its last saved step. No row when it''s published, being written (for 6 minutes at most), or failed and not asked for again. Refuses 22023 for a reveal under 24 hours old.';



CREATE OR REPLACE FUNCTION "public"."agent_sync_failed"() RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  update private.agent_sync set last_failed_at = now() where id;
$$;


ALTER FUNCTION "public"."agent_sync_failed"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_sync_failed"() IS 'The app''s server only: records that a sync failed. The history stays as it was.';



CREATE OR REPLACE FUNCTION "public"."agent_sync_status"() RETURNS TABLE("last_synced_at" timestamp with time zone, "last_failed_at" timestamp with time zone, "merged" integer, "open" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform private.require_admin_or_server();
  return query
    select sync.last_synced_at, sync.last_failed_at,
           (select count(*) from public.agent_pull_requests as pull where pull.state = 'merged')::integer,
           (select count(*) from public.agent_pull_requests as pull where pull.state = 'open')::integer
      from private.agent_sync as sync;
end;
$$;


ALTER FUNCTION "public"."agent_sync_status"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."agent_sync_status"() IS 'Admins and the server: when the pull requests were last synced and last failed to, and how many are merged and open.';



CREATE OR REPLACE FUNCTION "public"."before_user_created"("event" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO ''
    AS $$
declare
  app_metadata jsonb := coalesce(event -> 'user' -> 'app_metadata', '{}'::jsonb);
begin
  if app_metadata ->> 'provider' = 'google'
     or app_metadata ->> 'created_by' = 'radia-server' then
    return '{}'::jsonb;
  end if;

  return jsonb_build_object(
    'error', jsonb_build_object(
      'http_code', 403,
      'message', 'Sign-ups go through the Radia app.'
    )
  );
end;
$$;


ALTER FUNCTION "public"."before_user_created"("event" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."before_user_created"("event" "jsonb") IS 'Auth hook: only Google accounts and accounts made by Radia''s server may be created.';



CREATE OR REPLACE FUNCTION "public"."can_see_posts_of"("p_viewer" "uuid", "p_owner" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select coalesce(p_viewer = p_owner, false)
    or exists (
      select 1 from public.friendships
      where friendships.user_id = p_viewer and friendships.friend_id = p_owner
    )
    or exists (
      select 1
      from public.group_members as mine
      join public.group_members as theirs on theirs.group_id = mine.group_id
      where mine.user_id = p_viewer and theirs.user_id = p_owner
    )
$$;


ALTER FUNCTION "public"."can_see_posts_of"("p_viewer" "uuid", "p_owner" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."can_see_posts_of"("p_viewer" "uuid", "p_owner" "uuid") IS 'Whether p_viewer is p_owner, their friend, or in a group with them. Secret key only: asked before notifying someone about a reply.';



CREATE OR REPLACE FUNCTION "public"."cancel_friend_request"("p_person_id" "uuid") RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  delete from public.friend_requests
  where friend_requests.from_id = me and friend_requests.to_id = p_person_id;
  return private.relation(me, p_person_id);
end;
$$;


ALTER FUNCTION "public"."cancel_friend_request"("p_person_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_code"("p_code" "text") RETURNS TABLE("kind" "text", "target_id" "uuid", "target_name" "text", "member_count" integer, "status" "text")
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
  cleaned text := private.clean_code(p_code);
begin
  return query
    select
      'person'::text,
      personal_codes.user_id,
      profiles.display_name,
      null::integer,
      case
        when personal_codes.user_id = me then 'yourself'
        when exists (
          select 1 from public.friendships
          where friendships.user_id = me and friendships.friend_id = personal_codes.user_id
        ) then 'already'
        else 'new'
      end
    from public.personal_codes
    join public.profiles on profiles.id = personal_codes.user_id
    where personal_codes.code = cleaned;
  if found then
    return;
  end if;

  return query
    select
      'group'::text,
      groups.id,
      groups.name,
      (select count(*)::integer from public.group_members where group_members.group_id = groups.id),
      case
        when exists (
          select 1 from public.group_members
          where group_members.group_id = groups.id and group_members.user_id = me
        ) then 'already'
        else 'new'
      end
    from public.groups
    where groups.invite_code = cleaned;
end;
$$;


ALTER FUNCTION "public"."check_code"("p_code" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."claim_golden_record_notifications"("p_now" timestamp with time zone) RETURNS TABLE("pick_id" "uuid", "owner_id" "uuid", "giver_id" "uuid", "giver_name" "text")
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  with claimed as (
    insert into public.golden_record_notifications as note (pick_id, giver_id)
      select given.pick_id, given.user_id
        from public.golden_records as given
        join public.picks as pick on pick.id = given.pick_id
        where given.chosen_at <= p_now - interval '15 minutes'
          and given.chosen_at > p_now - interval '12 hours'
          and (
            exists (
              select 1 from public.friendships
              where friendships.user_id = pick.user_id and friendships.friend_id = given.user_id
            )
            or exists (
              select 1
                from public.group_members as one
                join public.group_members as other on other.group_id = one.group_id
                where one.user_id = pick.user_id and other.user_id = given.user_id
            )
          )
      on conflict do nothing
      returning note.pick_id, note.giver_id
  )
  select claimed.pick_id, pick.user_id, claimed.giver_id, giver.display_name
    from claimed
    join public.picks as pick on pick.id = claimed.pick_id
    join public.profiles as giver on giver.id = claimed.giver_id;
$$;


ALTER FUNCTION "public"."claim_golden_record_notifications"("p_now" timestamp with time zone) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."claim_golden_record_notifications"("p_now" timestamp with time zone) IS 'Secret key only: the golden records to announce at p_now (chosen 15 minutes to 12 hours before), recording them as announced in the same step.';



CREATE OR REPLACE FUNCTION "public"."comment_like_counts"("comment_ids" "uuid"[]) RETURNS TABLE("comment_id" "uuid", "likes" integer, "liked_by_you" boolean, "liked_by_author" boolean)
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO ''
    AS $$
begin
  if (select auth.uid()) is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if cardinality(comment_ids) > 200 then
    raise exception 'At most 200 comments at a time' using errcode = '22023';
  end if;
  return query
    select said.id, totals.likes, totals.liked_by_you, totals.liked_by_author
    from public.comments as said
    cross join lateral private.comment_like_totals(said.id) as totals
    where said.id = any (comment_ids)
      and totals.likes > 0;
end;
$$;


ALTER FUNCTION "public"."comment_like_counts"("comment_ids" "uuid"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."comment_like_counts"("comment_ids" "uuid"[]) IS 'How many people like each of these comments on picks, whether the caller does, and whether the pick''s owner does (never for their own comment). Only comments the caller can see that have likes, at most 200. Never who.';



CREATE OR REPLACE FUNCTION "public"."confirm_my_name"("p_name" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
  was_confirmed boolean;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;

  select profiles.name_confirmed into was_confirmed
  from public.profiles
  where profiles.id = me
  for update;

  if was_confirmed is null then
    raise exception 'No profile for this account.' using errcode = 'P0002';
  end if;

  update public.profiles
  set display_name = btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')),
      name_confirmed = true
  where profiles.id = me;

  if not was_confirmed then
    perform private.befriend_owner(me);
  end if;
end;
$$;


ALTER FUNCTION "public"."confirm_my_name"("p_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."connect_new_account"("p_user_id" "uuid", "p_code" "text") RETURNS TABLE("kind" "text", "target_id" "uuid", "target_name" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  cleaned text := private.clean_code(p_code);
  found_id uuid;
  found_name text;
begin
  select personal_codes.user_id, profiles.display_name
  into found_id, found_name
  from public.personal_codes
  join public.profiles on profiles.id = personal_codes.user_id
  where personal_codes.code = cleaned and personal_codes.user_id <> p_user_id;

  if found_id is not null then
    perform private.befriend(p_user_id, found_id);
    return query select 'person'::text, found_id, found_name;
    return;
  end if;

  select groups.id, groups.name
  into found_id, found_name
  from public.groups
  where groups.invite_code = cleaned;

  if found_id is not null then
    insert into public.group_members (group_id, user_id)
    values (found_id, p_user_id)
    on conflict do nothing;
    return query select 'group'::text, found_id, found_name;
  end if;
end;
$$;


ALTER FUNCTION "public"."connect_new_account"("p_user_id" "uuid", "p_code" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_group"("p_name" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
  new_group uuid;
  chosen_colour text;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;

  select colours.colour
  into chosen_colour
  from unnest(array['coral', 'tangerine', 'amber', 'lime', 'mint', 'sky', 'blue', 'pink'])
    as colours (colour)
  order by
    (
      select count(*)
      from public.group_members
      join public.groups on groups.id = group_members.group_id
      where group_members.user_id = me and groups.colour = colours.colour
    ),
    random()
  limit 1;

  -- The table's rules refuse names that are blank or over 30 characters.
  insert into public.groups (name, colour, invite_code, created_by)
  values (
    btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')),
    chosen_colour,
    private.new_code(),
    me
  )
  returning id into new_group;

  insert into public.group_members (group_id, user_id) values (new_group, me);
  return new_group;
end;
$$;


ALTER FUNCTION "public"."create_group"("p_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."decline_friend_request"("p_person_id" "uuid") RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  delete from public.friend_requests
  where friend_requests.from_id = p_person_id and friend_requests.to_id = me;
  return private.relation(me, p_person_id);
end;
$$;


ALTER FUNCTION "public"."decline_friend_request"("p_person_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."dismiss_friend_suggestion"("target" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if target is null or target = me then
    return;
  end if;
  if not exists (select 1 from public.profiles where profiles.id = me and profiles.name_confirmed) then
    return;
  end if;
  if not exists (select 1 from public.profiles where profiles.id = target) then
    return;
  end if;

  insert into public.friend_suggestion_dismissals (user_id, dismissed_id)
  values (me, target)
  on conflict (user_id, dismissed_id) do nothing;
end;
$$;


ALTER FUNCTION "public"."dismiss_friend_suggestion"("target" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."dismiss_friend_suggestion"("target" "uuid") IS 'Hides someone from the caller''s friend suggestions for good. Affects only the caller''s own suggestions.';



CREATE OR REPLACE FUNCTION "public"."display_name_taken"("p_name" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (
    select 1
    from public.profiles
    where profiles.name_confirmed
      and lower(profiles.display_name)
        = lower(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')))
  );
$$;


ALTER FUNCTION "public"."display_name_taken"("p_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."friend_lock_ins"("reveal" timestamp with time zone) RETURNS TABLE("user_id" "uuid", "locked_in" boolean)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select
    friendships.friend_id,
    exists (
      select 1
      from public.picks
      where picks.user_id = friendships.friend_id
        and picks.reveal_at = friend_lock_ins.reveal
    ) as locked_in
  from public.friendships
  where friendships.user_id = (select auth.uid())
    and friend_lock_ins.reveal > now();
$$;


ALTER FUNCTION "public"."friend_lock_ins"("reveal" timestamp with time zone) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."friend_lock_ins"("reveal" timestamp with time zone) IS 'For each of the caller''s friends: whether they have picked for the given upcoming reveal (yes or no only, never the song). Nothing about anyone else, or for a reveal that has passed.';



CREATE OR REPLACE FUNCTION "public"."friend_suggestions"("max_count" integer DEFAULT 5) RETURNS TABLE("user_id" "uuid", "display_name" "text", "avatar_url" "text", "mutual_count" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
  how_many integer := least(greatest(coalesce(max_count, 5), 1), 10);
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where profiles.id = me and profiles.name_confirmed) then
    return;
  end if;

  return query
    with
      my_friends as (
        select friendships.friend_id as id
        from public.friendships
        where friendships.user_id = me
      ),
      mutuals as (
        select theirs.user_id as id, count(*)::integer as n
        from public.friendships as theirs
        join my_friends on my_friends.id = theirs.friend_id
        group by theirs.user_id
      )
    select
      profiles.id,
      profiles.display_name,
      profiles.avatar_url,
      coalesce(mutuals.n, 0)
    from public.profiles
    left join mutuals on mutuals.id = profiles.id
    where profiles.id <> me
      and profiles.name_confirmed
      and (coalesce(mutuals.n, 0) > 0 or profiles.activity_score > 0)
      and not exists (select 1 from my_friends where my_friends.id = profiles.id)
      and not exists (
        select 1
        from public.friend_requests
        where (friend_requests.from_id = me and friend_requests.to_id = profiles.id)
           or (friend_requests.from_id = profiles.id and friend_requests.to_id = me)
      )
      and not exists (
        select 1
        from public.friend_suggestion_dismissals as dismissed
        where dismissed.user_id = me and dismissed.dismissed_id = profiles.id
      )
    order by
      20 * coalesce(mutuals.n, 0) + profiles.activity_score desc,
      coalesce(mutuals.n, 0) desc,
      profiles.activity_score desc,
      profiles.id
    limit how_many;
end;
$$;


ALTER FUNCTION "public"."friend_suggestions"("max_count" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."friend_suggestions"("max_count" integer) IS 'People the caller might know, best first: id, name, photo and mutual friend count only. Ranked by 20 x mutual friends + stored activity score.';



CREATE OR REPLACE FUNCTION "public"."friends_to_add"("p_group_id" "uuid") RETURNS TABLE("person_id" "uuid", "person_name" "text", "person_photo" "text", "can_add" boolean)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.group_members
    where group_members.group_id = p_group_id and group_members.user_id = me
  ) then
    raise exception 'You''re not in that group.' using errcode = '42501';
  end if;

  return query
    select friend.id, friend.display_name, friend.avatar_url, private.friends_can_add_to_groups(friend.id)
    from public.friendships
    join public.profiles as friend on friend.id = friendships.friend_id
    where friendships.user_id = me
      and friend.name_confirmed
      and not exists (
        select 1 from public.group_members
        where group_members.group_id = p_group_id and group_members.user_id = friend.id
      )
    order by lower(friend.display_name), friend.id;
end;
$$;


ALTER FUNCTION "public"."friends_to_add"("p_group_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."friends_to_add"("p_group_id" "uuid") IS 'The caller''s friends who aren''t in this group yet, and whether each lets friends add them to groups. Members of the group only.';



CREATE OR REPLACE FUNCTION "public"."give_golden_record"("p_pick_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
  revealed timestamptz;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;

  select pick.reveal_at into revealed
    from public.picks as pick
    where pick.id = p_pick_id
      and pick.reveal_at <= now()
      and pick.user_id <> me
      and pick.user_id in (select private.my_people());
  if revealed is null then
    raise exception 'You can''t give that song your golden record.' using errcode = '42501';
  end if;
  if now() >= revealed + interval '7 days' then
    raise exception 'That week is over.' using errcode = '55000';
  end if;

  insert into public.golden_records as mine (user_id, reveal_at, pick_id)
    values (me, revealed, p_pick_id)
    on conflict (user_id, reveal_at) do update
      set pick_id = excluded.pick_id, chosen_at = excluded.chosen_at
      where mine.pick_id <> excluded.pick_id;
end;
$$;


ALTER FUNCTION "public"."give_golden_record"("p_pick_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."give_golden_record"("p_pick_id" "uuid") IS 'Gives the caller''s golden record for that week to a revealed pick they can see, not their own, or moves it there. Until 7 days after the reveal.';



CREATE OR REPLACE FUNCTION "public"."golden_record_counts"("pick_ids" "uuid"[]) RETURNS TABLE("pick_id" "uuid", "golden_records" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if cardinality(golden_record_counts.pick_ids) > 200 then
    raise exception 'At most 200 picks at a time' using errcode = '22023';
  end if;

  return query
  select
    post.id,
    (select count(*)::integer from public.golden_records as given where given.pick_id = post.id)
  from public.picks as post
  where post.id = any (golden_record_counts.pick_ids)
    and post.reveal_at <= now()
    and post.user_id in (select private.my_people());
end;
$$;


ALTER FUNCTION "public"."golden_record_counts"("pick_ids" "uuid"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."golden_record_counts"("pick_ids" "uuid"[]) IS 'For each revealed pick the caller can see (at most 200 IDs): everyone''s golden records on it. A number only, never who; never answers for an upcoming pick.';



CREATE OR REPLACE FUNCTION "public"."group_lock_ins"("reveal" timestamp with time zone, "only_group" "uuid" DEFAULT NULL::"uuid") RETURNS TABLE("group_id" "uuid", "user_id" "uuid", "locked_in" boolean)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select
    members.group_id,
    members.user_id,
    exists (
      select 1
      from public.picks
      where picks.user_id = members.user_id
        and picks.reveal_at = group_lock_ins.reveal
    ) as locked_in
  from public.group_members as members
  where members.group_id in (
      select mine.group_id
      from public.group_members as mine
      where mine.user_id = (select auth.uid())
    )
    and (group_lock_ins.only_group is null or members.group_id = group_lock_ins.only_group)
    and group_lock_ins.reveal > now();
$$;


ALTER FUNCTION "public"."group_lock_ins"("reveal" timestamp with time zone, "only_group" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."group_lock_ins"("reveal" timestamp with time zone, "only_group" "uuid") IS 'For each member of the caller''s groups: whether they have picked for the given upcoming reveal (yes or no only, never the song). Nothing for other groups, or for a reveal that has passed.';



CREATE OR REPLACE FUNCTION "public"."group_streak"("p_group" "uuid", "latest" timestamp with time zone, "step" interval DEFAULT '7 days'::interval) RETURNS integer
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  streak integer := 0;
  reveal timestamptz := latest;
  half interval := step / 2;
begin
  if p_group is null or latest is null or step is null or step <= interval '0' then
    return 0;
  end if;
  if not exists (
    select 1 from public.group_members
    where group_members.group_id = p_group and group_members.user_id = auth.uid()
  ) then
    return 0;
  end if;

  -- At most 1000 reveals back: far more than any real streak, and it keeps a
  -- tiny step from looping for long.
  while streak < 1000 and reveal <= now() loop
    -- Nobody was a member yet: the streak ends here.
    exit when not exists (
      select 1 from public.group_members
      where group_members.group_id = p_group and group_members.joined_at <= reveal
    );
    -- Someone who was a member at this reveal has no pick for it.
    exit when exists (
      select 1 from public.group_members
      where group_members.group_id = p_group
        and group_members.joined_at <= reveal
        and not exists (
          select 1 from public.picks
          where picks.user_id = group_members.user_id
            -- The pick for this reveal (within half a step, like pick_streaks' rounding).
            and picks.reveal_at > reveal - half
            and picks.reveal_at <= reveal + half
            and picks.reveal_at <= now()
        )
    );
    streak := streak + 1;
    reveal := reveal - step;
  end loop;

  return streak;
end;
$$;


ALTER FUNCTION "public"."group_streak"("p_group" "uuid", "latest" timestamp with time zone, "step" interval) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."group_streak"("p_group" "uuid", "latest" timestamp with time zone, "step" interval) IS 'How many revealed weeks in a row every member of a group picked, back from the latest reveal, counting only those who were members at each reveal. 0 for anyone who isn''t a member.';



CREATE OR REPLACE FUNCTION "public"."handle_new_user"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  insert into public.profiles (id, display_name, name_confirmed)
  values (
    new.id,
    coalesce(
      private.tidy_new_name(new.raw_user_meta_data ->> 'display_name'),
      private.tidy_new_name(new.raw_user_meta_data ->> 'full_name'),
      private.tidy_new_name(new.raw_user_meta_data ->> 'name'),
      private.tidy_new_name(split_part(new.email, '@', 1)),
      'Friend'
    ),
    false
  );

  insert into public.personal_codes (user_id, code)
  values (new.id, private.new_code());

  return new;
end;
$$;


ALTER FUNCTION "public"."handle_new_user"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."has_sent_feedback"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (select 1 from public.feedback where feedback.user_id = (select auth.uid()))
$$;


ALTER FUNCTION "public"."has_sent_feedback"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."has_sent_feedback"() IS 'Whether the caller has ever sent feedback. Never about anyone else.';



CREATE OR REPLACE FUNCTION "public"."is_admin"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (
    select 1 from public.admins where admins.user_id = (select auth.uid())
  );
$$;


ALTER FUNCTION "public"."is_admin"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."is_admin"() IS 'True when the caller''s account is in admins; false otherwise (logged out included).';



CREATE OR REPLACE FUNCTION "public"."join_group"("p_code" "text") RETURNS TABLE("status" "text", "target_id" "uuid", "target_name" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
  cleaned text := private.clean_code(p_code);
  found_group uuid;
  found_name text;
  added integer;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;

  select groups.id, groups.name
  into found_group, found_name
  from public.groups
  where groups.invite_code = cleaned;

  if found_group is null then
    if exists (select 1 from public.personal_codes where personal_codes.code = cleaned) then
      return query select 'person_code'::text, null::uuid, null::text;
    else
      return query select 'not_found'::text, null::uuid, null::text;
    end if;
    return;
  end if;

  insert into public.group_members (group_id, user_id)
  values (found_group, me)
  on conflict do nothing;
  get diagnostics added = row_count;

  return query
    select case when added > 0 then 'joined' else 'already' end, found_group, found_name;
end;
$$;


ALTER FUNCTION "public"."join_group"("p_code" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."leave_group"("p_group_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  delete from public.group_members
  where group_members.group_id = p_group_id and group_members.user_id = me;
end;
$$;


ALTER FUNCTION "public"."leave_group"("p_group_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."mix_answerers"("p_prompt_id" "uuid") RETURNS TABLE("person_id" "uuid", "person_name" "text", "person_photo" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select
    profiles.id,
    profiles.display_name,
    profiles.avatar_url
  from public.mix_answers
  join public.mix_prompts on mix_prompts.id = mix_answers.prompt_id
  join public.profiles on profiles.id = mix_answers.user_id
  where mix_answers.prompt_id = mix_answerers.p_prompt_id
    and mix_prompts.opens_at <= now()
    and mix_answers.user_id in (select private.my_people())
    and mix_answers.user_id <> (select auth.uid())
  order by mix_answers.created_at, mix_answers.id;
$$;


ALTER FUNCTION "public"."mix_answerers"("p_prompt_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."mix_answerers"("p_prompt_id" "uuid") IS 'The caller''s connections who have answered a Midweek Mix prompt, earliest first: ID, name and photo only, never the song. Nothing for a prompt that hasn''t opened.';



CREATE OR REPLACE FUNCTION "public"."mix_comment_like_counts"("comment_ids" "uuid"[]) RETURNS TABLE("comment_id" "uuid", "likes" integer, "liked_by_you" boolean, "liked_by_author" boolean)
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO ''
    AS $$
begin
  if (select auth.uid()) is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if cardinality(comment_ids) > 200 then
    raise exception 'At most 200 comments at a time' using errcode = '22023';
  end if;
  return query
    select said.id, totals.likes, totals.liked_by_you, totals.liked_by_author
    from public.mix_comments as said
    cross join lateral private.mix_comment_like_totals(said.id) as totals
    where said.id = any (comment_ids)
      and totals.likes > 0;
end;
$$;


ALTER FUNCTION "public"."mix_comment_like_counts"("comment_ids" "uuid"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."mix_comment_like_counts"("comment_ids" "uuid"[]) IS 'How many people like each of these comments on Midweek Mix answers, whether the caller does, and whether the answer''s owner does (never for their own comment). Only comments the caller can see that have likes, at most 200. Never who.';



CREATE OR REPLACE FUNCTION "public"."mutual_friends"("p_person_id" "uuid") RETURNS TABLE("person_id" "uuid", "person_name" "text", "person_photo" "text")
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if p_person_id = me
    or not exists (select 1 from public.profiles where profiles.id = p_person_id and profiles.name_confirmed)
  then
    return;
  end if;
  return query
    select profiles.id, profiles.display_name, profiles.avatar_url
    from public.friendships as mine
    join public.friendships as theirs on theirs.friend_id = mine.friend_id and theirs.user_id = p_person_id
    join public.profiles on profiles.id = mine.friend_id
    where mine.user_id = me
      and profiles.name_confirmed
    order by lower(profiles.display_name), profiles.id;
end;
$$;


ALTER FUNCTION "public"."mutual_friends"("p_person_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."mutual_friends"("p_person_id" "uuid") IS 'The caller''s own friends who are also friends with this person: ID, name and photo, by name.';



CREATE OR REPLACE FUNCTION "public"."my_friend_requests"() RETURNS TABLE("person_id" "uuid", "person_name" "text", "person_photo" "text", "requested_at" timestamp with time zone, "connected" boolean)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  return query
    select
      profiles.id,
      profiles.display_name,
      profiles.avatar_url,
      friend_requests.created_at,
      profiles.id in (select private.my_people())
    from public.friend_requests
    join public.profiles on profiles.id = friend_requests.from_id
    where friend_requests.to_id = me
    order by friend_requests.created_at desc, profiles.id;
end;
$$;


ALTER FUNCTION "public"."my_friend_requests"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."my_group_streaks"("latest" timestamp with time zone, "step" interval DEFAULT '7 days'::interval) RETURNS TABLE("group_id" "uuid", "streak" integer)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
  select group_members.group_id, public.group_streak(group_members.group_id, latest, step)
  from public.group_members
  where group_members.user_id = (select auth.uid());
$$;


ALTER FUNCTION "public"."my_group_streaks"("latest" timestamp with time zone, "step" interval) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."my_group_streaks"("latest" timestamp with time zone, "step" interval) IS 'Every group streak of the caller''s own groups, one row per group, counted as group_streak counts it. Nothing about groups the caller isn''t in.';



CREATE OR REPLACE FUNCTION "public"."my_preferences"() RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select coalesce(
    (select profiles.preferences from public.profiles where profiles.id = (select auth.uid())),
    '{}'::jsonb
  );
$$;


ALTER FUNCTION "public"."my_preferences"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."my_preferences"() IS 'The caller''s own preferences ({} if none). Nothing about anyone else.';



CREATE OR REPLACE FUNCTION "public"."new_group_code"("p_group_id" "uuid") RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
  fresh text;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  update public.groups
  set invite_code = private.new_code()
  where groups.id = p_group_id and groups.created_by = me
  returning invite_code into fresh;
  if fresh is null then
    raise exception 'Only the group''s creator can change its code.' using errcode = '42501';
  end if;
  return fresh;
end;
$$;


ALTER FUNCTION "public"."new_group_code"("p_group_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."new_personal_code"() RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
  fresh text;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  insert into public.personal_codes (user_id, code)
  values (me, private.new_code())
  on conflict (user_id) do update set code = excluded.code, created_at = now()
  returning code into fresh;
  return fresh;
end;
$$;


ALTER FUNCTION "public"."new_personal_code"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."notification_keys"() RETURNS TABLE("vapid_public_key" "text", "vapid_private_key" "text", "cron_secret" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select
    (select decrypted_secret from vault.decrypted_secrets where name = 'radia_vapid_public_key'),
    (select decrypted_secret from vault.decrypted_secrets where name = 'radia_vapid_private_key'),
    (select decrypted_secret from vault.decrypted_secrets where name = 'radia_cron_secret')
$$;


ALTER FUNCTION "public"."notification_keys"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."password_reset_allowed"("p_email" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (
    select 1
    from auth.users
    where lower(users.email) = lower(btrim(coalesce(p_email, '')))
      and users.deleted_at is null
      and coalesce(users.raw_app_meta_data -> 'providers', '[]'::jsonb) ? 'email'
      and coalesce(users.raw_app_meta_data -> 'google_linked', 'false'::jsonb) <> 'true'::jsonb
  );
$$;


ALTER FUNCTION "public"."password_reset_allowed"("p_email" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."people_cards"("person_ids" "uuid"[]) RETURNS TABLE("person_id" "uuid", "person_name" "text", "person_photo" "text", "relation" "text")
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if cardinality(person_ids) > 200 then
    raise exception 'At most 200 people at a time' using errcode = '22023';
  end if;
  return query
    select profiles.id, profiles.display_name, profiles.avatar_url, private.relation(me, profiles.id)
    from public.profiles
    where profiles.id = any (person_ids)
      and profiles.name_confirmed;
end;
$$;


ALTER FUNCTION "public"."people_cards"("person_ids" "uuid"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."people_cards"("person_ids" "uuid"[]) IS 'Name, current photo and the caller''s link (friend, received, sent or none) for these confirmed accounts, at most 200. Nothing else about them.';



CREATE OR REPLACE FUNCTION "public"."pick_streaks"("people" "uuid"[], "latest" timestamp with time zone, "step" interval DEFAULT '7 days'::interval) RETURNS TABLE("user_id" "uuid", "streak" integer)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
  with weeks as (
    select
      picks.user_id,
      -- 0 for the latest reveal, 1 for the one before, and so on.
      round(extract(epoch from (latest - picks.reveal_at)) / extract(epoch from step))::integer as weeks_ago
    from public.picks
    where picks.user_id = any (people)
      and picks.reveal_at <= least(latest, now())
  ),
  numbered as (
    select
      weeks.user_id,
      weeks.weeks_ago,
      row_number() over (partition by weeks.user_id order by weeks.weeks_ago) - 1 as place
    from weeks
    where weeks.weeks_ago >= 0
  )
  -- Weeks in an unbroken run from the latest reveal: after the first gap,
  -- each week's "weeks ago" is ahead of its place in the list, so it stops counting.
  select numbered.user_id, (count(*) filter (where numbered.weeks_ago = numbered.place))::integer as streak
  from numbered
  group by numbered.user_id;
$$;


ALTER FUNCTION "public"."pick_streaks"("people" "uuid"[], "latest" timestamp with time zone, "step" interval) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."pick_streaks"("people" "uuid"[], "latest" timestamp with time zone, "step" interval) IS 'How many revealed weeks in a row each person has picked, back from the latest reveal. Only counts picks the caller can see, and never one for a reveal still to come.';



CREATE OR REPLACE FUNCTION "public"."post_counts"("pick_ids" "uuid"[]) RETURNS TABLE("pick_id" "uuid", "likes" integer, "comments" integer, "listeners" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if cardinality(post_counts.pick_ids) > 200 then
    raise exception 'At most 200 picks at a time' using errcode = '22023';
  end if;

  return query
  select
    post.id,
    (select count(*)::integer from public.likes as liked where liked.pick_id = post.id),
    (select count(*)::integer from public.comments as comment where comment.pick_id = post.id),
    (
      select count(*)::integer
      from public.post_listens as listen
      where listen.pick_id = post.id
        and listen.user_id <> post.user_id
    )
  from public.picks as post
  where post.id = any (post_counts.pick_ids)
    and post.reveal_at <= now()
    and post.user_id in (select private.my_people());
end;
$$;


ALTER FUNCTION "public"."post_counts"("pick_ids" "uuid"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."post_counts"("pick_ids" "uuid"[]) IS 'For each revealed pick the caller can see (at most 200 IDs): total likes, comments and listeners (not the poster). Numbers only, never who; never answers for an upcoming pick.';



CREATE OR REPLACE FUNCTION "public"."post_listen_counts"("pick_ids" "uuid"[]) RETURNS TABLE("pick_id" "uuid", "listeners" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if cardinality(post_listen_counts.pick_ids) > 200 then
    raise exception 'At most 200 picks at a time' using errcode = '22023';
  end if;

  return query
  select
    post.id,
    (
      select count(*)::integer
      from public.post_listens as listen
      where listen.pick_id = post.id
        and listen.user_id <> post.user_id
    )
  from public.picks as post
  where post.id = any (post_listen_counts.pick_ids)
    and post.reveal_at <= now()
    and post.user_id in (select private.my_people());
end;
$$;


ALTER FUNCTION "public"."post_listen_counts"("pick_ids" "uuid"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."post_listen_counts"("pick_ids" "uuid"[]) IS 'For each revealed pick the caller can see (at most 200 IDs): how many different people other than the poster have played its preview. Numbers only, never who; never answers for an upcoming pick.';



CREATE OR REPLACE FUNCTION "public"."purge_old_timings"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  removed integer;
begin
  delete from public.timings where timings.recorded_at < now() - interval '90 days';
  get diagnostics removed = row_count;
  return removed;
end;
$$;


ALTER FUNCTION "public"."purge_old_timings"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."purge_old_timings"() IS 'Deletes timings over 90 days old and returns how many. Secret key (and Cron) only. Never touches activity_days.';



CREATE OR REPLACE FUNCTION "public"."purge_unconfirmed_accounts"("p_older_than" interval DEFAULT '24:00:00'::interval) RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  deleted integer;
begin
  with gone as (
    delete from auth.users
    using public.profiles
    where profiles.id = users.id
      and not profiles.name_confirmed
      and private.google_only(users.raw_app_meta_data)
      and coalesce(users.raw_app_meta_data ->> 'name_confirmed', '') <> 'true'
      and users.created_at < now() - p_older_than
    returning users.id
  )
  select count(*)::integer into deleted from gone;
  return deleted;
end;
$$;


ALTER FUNCTION "public"."purge_unconfirmed_accounts"("p_older_than" interval) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."record_mix_listen"("p_answer_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  insert into public.mix_listens (user_id, answer_id)
    select me, heard.answer_id from private.mix_answer_heard_by_me(p_answer_id) as heard
    on conflict (user_id, answer_id) do nothing;
end;
$$;


ALTER FUNCTION "public"."record_mix_listen"("p_answer_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."record_mix_listen"("p_answer_id" "uuid") IS 'Records the caller''s first listen of a Midweek Mix answer they may read (never their own).';



CREATE OR REPLACE FUNCTION "public"."record_mix_open"("p_prompt_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  insert into public.mix_opens (user_id, prompt_id)
    select me, prompts.id
      from public.mix_prompts as prompts
      where prompts.id = p_prompt_id
        and prompts.confirmed
        and prompts.opens_at <= now()
        and prompts.closes_at > now()
    on conflict (user_id, prompt_id) do nothing;
end;
$$;


ALTER FUNCTION "public"."record_mix_open"("p_prompt_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."record_mix_open"("p_prompt_id" "uuid") IS 'Records the caller''s first open of a Midweek Mix prompt that is taking answers. Ignores any other prompt.';



CREATE OR REPLACE FUNCTION "public"."record_mix_spotify_open"("p_answer_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
  today date := (now() at time zone 'Australia/Brisbane')::date;
  answer_prompt uuid;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  select answers.prompt_id into answer_prompt
    from public.mix_answers as answers
    where answers.id = p_answer_id
      and (
        answers.user_id = me
        or (
          answers.user_id in (select private.my_people())
          and answers.prompt_id in (select private.my_mix_prompt_ids())
        )
      );
  if answer_prompt is null then
    return;
  end if;

  insert into public.mix_spotify_open_days as days (user_id, prompt_id, day, opens)
    values (me, answer_prompt, today, 1)
    on conflict (user_id, prompt_id, day) do update
      set opens = days.opens + 1
      where days.opens < 200;
end;
$$;


ALTER FUNCTION "public"."record_mix_spotify_open"("p_answer_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."record_mix_spotify_open"("p_answer_id" "uuid") IS 'Adds 1 to the caller''s mix Spotify opens for the answer''s prompt and today (Brisbane), up to 200, for an answer they may read.';



CREATE OR REPLACE FUNCTION "public"."record_playback"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
  today date := (now() at time zone 'Australia/Brisbane')::date;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  insert into public.playback_days as days (user_id, day, plays)
    values (me, today, 1)
    on conflict (user_id, day) do update
      set plays = days.plays + 1
      where days.plays < 200;
end;
$$;


ALTER FUNCTION "public"."record_playback"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."record_playback"() IS 'Records that the caller started a preview: adds 1 to their playback_days row for today (Brisbane), at most 200 a day. Acts on the caller''s own row only.';



CREATE OR REPLACE FUNCTION "public"."record_post_listen"("pick_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  insert into public.post_listens (pick_id, user_id)
    select post.id, me
    from public.picks as post
    where post.id = record_post_listen.pick_id
      and post.reveal_at <= now()
      and post.user_id <> me
      and post.user_id in (select private.my_people())
    on conflict do nothing;
end;
$$;


ALTER FUNCTION "public"."record_post_listen"("pick_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."record_post_listen"("pick_id" "uuid") IS 'Records the caller as a listener of a revealed pick they can see that isn''t their own, once. Does nothing (without an error) for any other ID.';



CREATE OR REPLACE FUNCTION "public"."record_reveal_open"("p_reveal_at" timestamp with time zone) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."record_reveal_open"("p_reveal_at" timestamp with time zone) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."record_reveal_open"("p_reveal_at" timestamp with time zone) IS 'Records the caller''s first open of a reveal that has happened and that they picked for. Ignores any other.';



CREATE OR REPLACE FUNCTION "public"."record_spotify_open"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
  today date := (now() at time zone 'Australia/Brisbane')::date;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  insert into public.spotify_open_days as days (user_id, day, opens)
    values (me, today, 1)
    on conflict (user_id, day) do update
      set opens = days.opens + 1
      where days.opens < 200;
end;
$$;


ALTER FUNCTION "public"."record_spotify_open"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."record_spotify_open"() IS 'Records that the caller tapped "Open in Spotify": adds 1 to their spotify_open_days row for today (Brisbane), at most 200 a day. Acts on the caller''s own row only.';



CREATE OR REPLACE FUNCTION "public"."record_timings"("p_events" "jsonb") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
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
$_$;


ALTER FUNCTION "public"."record_timings"("p_events" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."record_timings"("p_events" "jsonb") IS 'Stores 1 to 20 timings ({kind, ms, ok, detail?}) for the caller and returns how many. One bad event refuses the batch.';



CREATE OR REPLACE FUNCTION "public"."record_visit"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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

  insert into public.activity_hours (user_id, day, hour)
    values (me, today, extract(hour from seen_now at time zone 'Australia/Brisbane')::smallint)
    on conflict (user_id, day, hour) do nothing;
end;
$$;


ALTER FUNCTION "public"."record_visit"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."record_visit"() IS 'Records that the caller is using the app: a new visit after 30+ minutes away, otherwise the same one, and the Brisbane hour either way. Acts on the caller''s own activity_days and activity_hours only.';



CREATE OR REPLACE FUNCTION "public"."refresh_activity_scores"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  ran_at timestamptz := now();
  since timestamptz := ran_at - interval '28 days';
  -- The last 28 Brisbane dates: today and the 27 before it.
  first_day date := (ran_at at time zone 'Australia/Brisbane')::date - 27;
begin
  with
    pick_counts as (
      select picks.user_id, count(*) as n
      from public.picks
      where picks.reveal_at > since and picks.reveal_at <= ran_at
      group by picks.user_id
    ),
    comment_counts as (
      select comments.user_id, count(*) as n
      from public.comments
      where comments.created_at > since and comments.created_at <= ran_at
      group by comments.user_id
    ),
    like_counts as (
      select likes.user_id, count(*) as n
      from public.likes
      where likes.created_at > since and likes.created_at <= ran_at
      group by likes.user_id
    ),
    play_counts as (
      select playback_days.user_id, sum(playback_days.plays) as n
      from public.playback_days
      where playback_days.day >= first_day
      group by playback_days.user_id
    ),
    visit_counts as (
      select activity_days.user_id, sum(activity_days.visits) as n
      from public.activity_days
      where activity_days.day >= first_day
      group by activity_days.user_id
    ),
    last_seen as (
      select activity_days.user_id, max(activity_days.last_seen_at) as at
      from public.activity_days
      group by activity_days.user_id
    ),
    scores as (
      select
        profiles.id,
        least(coalesce(pick_counts.n, 0) * 5, 20)
          + least(coalesce(comment_counts.n, 0) * 2, 15)
          + least(coalesce(like_counts.n, 0), 15)
          + least(coalesce(play_counts.n, 0) * 0.5, 10)
          + least(coalesce(visit_counts.n, 0), 20)
          + case
              when last_seen.at is null then 0
              when last_seen.at > ran_at - interval '24 hours' then 20
              when last_seen.at > ran_at - interval '3 days' then 15
              when last_seen.at > ran_at - interval '7 days' then 10
              when last_seen.at > ran_at - interval '28 days' then 5
              else 0
            end as score
      from public.profiles
      left join pick_counts on pick_counts.user_id = profiles.id
      left join comment_counts on comment_counts.user_id = profiles.id
      left join like_counts on like_counts.user_id = profiles.id
      left join play_counts on play_counts.user_id = profiles.id
      left join visit_counts on visit_counts.user_id = profiles.id
      left join last_seen on last_seen.user_id = profiles.id
    )
  update public.profiles
  set activity_score = scores.score,
      activity_score_updated_at = ran_at
  from scores
  where profiles.id = scores.id;
end;
$$;


ALTER FUNCTION "public"."refresh_activity_scores"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."refresh_activity_scores"() IS 'Recomputes every profile''s activity_score from the last 28 days. Secret key and the daily Cron job only.';



CREATE OR REPLACE FUNCTION "public"."release_golden_record_notifications"("p_pick_ids" "uuid"[], "p_giver_ids" "uuid"[]) RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  delete from public.golden_record_notifications as note
    using unnest(p_pick_ids, p_giver_ids) as pair (pick_id, giver_id)
    where note.pick_id = pair.pick_id and note.giver_id = pair.giver_id;
$$;


ALTER FUNCTION "public"."release_golden_record_notifications"("p_pick_ids" "uuid"[], "p_giver_ids" "uuid"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."release_golden_record_notifications"("p_pick_ids" "uuid"[], "p_giver_ids" "uuid"[]) IS 'Secret key only: forgets that these golden records were announced, pair by pair, so they can be claimed again.';



CREATE OR REPLACE FUNCTION "public"."reminder_friends"("p_reveal_at" timestamp with time zone, "p_people" "uuid"[]) RETURNS TABLE("user_id" "uuid", "friends_picked" integer, "names" "text"[])
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  with
    pairs as (
      select
        friendships.user_id as me,
        friendships.friend_id as friend,
        friendships.created_at as friends_since,
        exists (
          select 1
          from public.picks
          where picks.user_id = friendships.friend_id
            and picks.reveal_at = p_reveal_at
        ) as picked
      from public.friendships
      where friendships.user_id = any (p_people)
        and p_reveal_at > now()
    ),
    -- Everything one person did on another's post or answer, in the last 56 days.
    comments_made as (
      select
        comments.user_id as actor,
        picks.user_id as owner,
        comments.created_at as at,
        row_number() over (
          partition by comments.user_id, comments.pick_id
          order by comments.created_at desc
        ) as newest
      from public.comments
      join public.picks on picks.id = comments.pick_id
      where comments.created_at > now() - interval '56 days'
      union all
      select
        mix_comments.user_id,
        mix_answers.user_id,
        mix_comments.created_at,
        row_number() over (
          partition by mix_comments.user_id, mix_comments.answer_id
          order by mix_comments.created_at desc
        )
      from public.mix_comments
      join public.mix_answers on mix_answers.id = mix_comments.answer_id
      where mix_comments.created_at > now() - interval '56 days'
    ),
    activity as (
      select actor, owner, at, 3 as mine, 1.5 as theirs
      from comments_made
      where newest <= 3
      union all
      select likes.user_id, picks.user_id, likes.created_at, 2, 1
      from public.likes
      join public.picks on picks.id = likes.pick_id
      where likes.created_at > now() - interval '56 days'
      union all
      select mix_likes.user_id, mix_answers.user_id, mix_likes.created_at, 2, 1
      from public.mix_likes
      join public.mix_answers on mix_answers.id = mix_likes.answer_id
      where mix_likes.created_at > now() - interval '56 days'
      union all
      select post_listens.user_id, picks.user_id, post_listens.first_listened_at, 1, 0
      from public.post_listens
      join public.picks on picks.id = post_listens.pick_id
      where post_listens.first_listened_at > now() - interval '56 days'
      union all
      select mix_listens.user_id, mix_answers.user_id, mix_listens.listened_at, 1, 0
      from public.mix_listens
      join public.mix_answers on mix_answers.id = mix_listens.answer_id
      where mix_listens.listened_at > now() - interval '56 days'
    ),
    -- What each person did on each other person's songs, added up once.
    totals as (
      select
        activity.actor,
        activity.owner,
        sum(activity.mine * age.weight) as mine,
        sum(activity.theirs * age.weight) as theirs
      from activity
      cross join lateral (
        select case when activity.at > now() - interval '28 days' then 1 else 0.5 end as weight
      ) as age
      group by activity.actor, activity.owner
    ),
    ranked as (
      select
        pairs.me,
        profiles.display_name,
        row_number() over (
          partition by pairs.me
          order by
            coalesce(by_me.mine, 0) + coalesce(by_them.theirs, 0) desc,
            (
              select count(*)
              from public.group_members as my_groups
              join public.group_members as their_groups on their_groups.group_id = my_groups.group_id
              where my_groups.user_id = pairs.me
                and their_groups.user_id = pairs.friend
            ) desc,
            pairs.friends_since desc,
            pairs.friend
        ) as place
      from pairs
      join public.profiles on profiles.id = pairs.friend
      left join totals as by_me on by_me.actor = pairs.me and by_me.owner = pairs.friend
      left join totals as by_them on by_them.actor = pairs.friend and by_them.owner = pairs.me
      where pairs.picked
    ),
    named as (
      select
        ranked.me,
        array_agg(ranked.display_name order by ranked.place) as names
      from ranked
      where ranked.place <= 3
      group by ranked.me
    )
  select
    pairs.me,
    (count(*) filter (where pairs.picked))::integer,
    coalesce(named.names, '{}'::text[])
  from pairs
  left join named on named.me = pairs.me
  group by pairs.me, named.names;
$$;


ALTER FUNCTION "public"."reminder_friends"("p_reveal_at" timestamp with time zone, "p_people" "uuid"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."reminder_friends"("p_reveal_at" timestamp with time zone, "p_people" "uuid"[]) IS 'For the pick reminders: how many of each person''s friends have picked for the given upcoming reveal, and the names of the three closest who have. Never the song, a score, or who did what. Secret key only.';



CREATE OR REPLACE FUNCTION "public"."remove_friend"("p_friend_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  delete from public.friendships
  where (friendships.user_id = me and friendships.friend_id = p_friend_id)
     or (friendships.user_id = p_friend_id and friendships.friend_id = me);
end;
$$;


ALTER FUNCTION "public"."remove_friend"("p_friend_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."remove_group_member"("p_group_id" "uuid", "p_member_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.groups where groups.id = p_group_id and groups.created_by = me
  ) then
    raise exception 'Only the group''s creator can remove people.' using errcode = '42501';
  end if;
  if p_member_id = me then
    raise exception 'To leave a group, use leave_group.' using errcode = '22023';
  end if;
  delete from public.group_members
  where group_members.group_id = p_group_id and group_members.user_id = p_member_id;
end;
$$;


ALTER FUNCTION "public"."remove_group_member"("p_group_id" "uuid", "p_member_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."remove_push_subscription"("p_endpoint" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  delete from public.push_subscriptions
  where push_subscriptions.endpoint = p_endpoint and push_subscriptions.user_id = me;
end;
$$;


ALTER FUNCTION "public"."remove_push_subscription"("p_endpoint" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."request_friend_from_suggestion"("p_person_id" "uuid") RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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
    insert into public.suggestion_friend_requests (user_id, suggested_id, requested_at, accepted_at)
    values (me, p_person_id, now(), now())
    on conflict (user_id, suggested_id) do nothing;
  end if;
  return linked;
end;
$$;


ALTER FUNCTION "public"."request_friend_from_suggestion"("p_person_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."request_friend_from_suggestion"("p_person_id" "uuid") IS '"Add friend" on a friend suggestion: send_friend_request, and a record of it for the admin centre''s counts (the caller as the asker).';



CREATE OR REPLACE FUNCTION "public"."save_push_subscription"("p_endpoint" "text", "p_p256dh" "text", "p_auth" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if p_endpoint is null or p_endpoint !~ (
    '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com'
    || '|[a-z0-9-]+\.notify\.windows\.com|[a-z0-9.-]+\.push\.apple\.com)/'
  ) then
    raise exception 'That isn''t a notification service Radia knows.' using errcode = '22023';
  end if;
  if coalesce(p_p256dh, '') !~ '^[A-Za-z0-9_-]{80,100}={0,2}$'
    or coalesce(p_auth, '') !~ '^[A-Za-z0-9_-]{16,32}={0,2}$' then
    raise exception 'Those notification keys don''t look right.' using errcode = '22023';
  end if;

  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth)
  values (p_endpoint, me, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        created_at = now();
end;
$_$;


ALTER FUNCTION "public"."save_push_subscription"("p_endpoint" "text", "p_p256dh" "text", "p_auth" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."search_people"("p_query" "text") RETURNS TABLE("person_id" "uuid", "person_name" "text", "person_photo" "text", "relation" "text", "connected" boolean)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
  term text := lower(btrim(regexp_replace(coalesce(p_query, ''), '\s+', ' ', 'g')));
  -- What was typed, with LIKE's wildcards (% and _) made into plain letters.
  pattern text;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if char_length(term) < 2 then
    return;
  end if;
  pattern := replace(replace(replace(left(term, 50), '\', '\\'), '%', '\%'), '_', '\_');

  return query
    select
      profiles.id,
      profiles.display_name,
      profiles.avatar_url,
      private.relation(me, profiles.id),
      profiles.id in (select private.my_people())
    from public.profiles
    where profiles.id <> me
      and profiles.name_confirmed
      and lower(profiles.display_name) like ('%' || pattern || '%')
    order by
      case
        when lower(profiles.display_name) like (pattern || '%') then 0
        when lower(profiles.display_name) like ('% ' || pattern || '%') then 1
        else 2
      end,
      lower(profiles.display_name),
      profiles.id
    limit 10;
end;
$$;


ALTER FUNCTION "public"."search_people"("p_query" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."send_feedback"("p_enjoyment" integer DEFAULT NULL::integer, "p_ease" integer DEFAULT NULL::integer, "p_recommend" integer DEFAULT NULL::integer, "p_improvement" "text" DEFAULT NULL::"text", "p_problem" "text" DEFAULT NULL::"text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
declare
  me uuid := (select auth.uid());
  -- Without the spaces and line breaks at either end; blank text is no answer.
  improvement_text text := nullif(regexp_replace(p_improvement, '^\s+|\s+$', '', 'g'), '');
  problem_text text := nullif(regexp_replace(p_problem, '^\s+|\s+$', '', 'g'), '');
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where profiles.id = me and profiles.name_confirmed) then
    raise exception 'Confirm your name first' using errcode = '42501';
  end if;

  if num_nonnulls(p_enjoyment, p_ease, p_recommend, improvement_text, problem_text) = 0 then
    raise exception 'Answer at least one question' using errcode = '22023';
  end if;
  if p_enjoyment not between 1 and 5 or p_ease not between 1 and 5 or p_recommend not between 0 and 10 then
    raise exception 'A rating is off its scale' using errcode = '22023';
  end if;
  if char_length(improvement_text) > 1000 or char_length(problem_text) > 1000 then
    raise exception 'Text is at most 1000 characters' using errcode = '22023';
  end if;

  -- One at a time per person, so the limit can't be dodged by sending several
  -- at once.
  perform pg_advisory_xact_lock(hashtextextended('send_feedback:' || me::text, 0));
  if (select count(*) from public.feedback
        where feedback.user_id = me and feedback.sent_at > now() - interval '24 hours') >= 10 then
    raise exception 'Too much feedback in the last 24 hours' using errcode = '54000';
  end if;

  insert into public.feedback (user_id, enjoyment, ease, recommend, improvement, problem)
    values (me, p_enjoyment, p_ease, p_recommend, improvement_text, problem_text);
end;
$_$;


ALTER FUNCTION "public"."send_feedback"("p_enjoyment" integer, "p_ease" integer, "p_recommend" integer, "p_improvement" "text", "p_problem" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."send_feedback"("p_enjoyment" integer, "p_ease" integer, "p_recommend" integer, "p_improvement" "text", "p_problem" "text") IS 'Saves the caller''s answers to the feedback survey. Refuses a blank survey, a rating off its scale or text over 1,000 characters (22023), and an 11th within 24 hours (54000).';



CREATE OR REPLACE FUNCTION "public"."send_friend_request"("p_person_id" "uuid") RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
  linked text;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if p_person_id = me then
    raise exception 'You can''t send yourself a friend request.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where profiles.id = p_person_id) then
    raise exception 'There''s nobody on Radia with that id.' using errcode = 'P0002';
  end if;

  linked := private.relation(me, p_person_id);
  if linked = 'received' then
    -- They'd already asked you, so that's a yes from both of you. (Making
    -- the friendship removes the request.)
    perform private.befriend(me, p_person_id);
  elsif linked = 'none' then
    insert into public.friend_requests (from_id, to_id)
    values (me, p_person_id)
    on conflict do nothing;
  end if;
  return private.relation(me, p_person_id);
end;
$$;


ALTER FUNCTION "public"."send_friend_request"("p_person_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_my_preference"("key" "text", "value" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
  updated jsonb;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if key is null or char_length(key) < 1 or char_length(key) > 64 then
    raise exception 'A preference''s name must be 1 to 64 characters' using errcode = '22023';
  end if;

  select profiles.preferences || jsonb_build_object(key, coalesce(value, 'null'::jsonb))
    into updated
    from public.profiles
    where profiles.id = me;
  if updated is null then
    raise exception 'No profile' using errcode = 'P0002';
  end if;
  if octet_length(updated::text) > 4096 then
    raise exception 'Preferences can be at most 4096 bytes' using errcode = '22023';
  end if;

  update public.profiles set preferences = updated where profiles.id = me;
  return updated;
end;
$$;


ALTER FUNCTION "public"."set_my_preference"("key" "text", "value" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."set_my_preference"("key" "text", "value" "jsonb") IS 'Sets one key of the caller''s own preferences, keeping the rest, and returns them. Key: 1 to 64 characters. Preferences: at most 4096 bytes.';



CREATE OR REPLACE FUNCTION "public"."set_notification_setting"("p_kind" "text", "p_on" boolean) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  if p_kind is null
    or p_kind not in ('reminder', 'reveal', 'friend_request', 'request_accepted', 'group_add', 'comment', 'golden_record', 'mix')
    or p_on is null then
    raise exception 'There''s no such notification switch.' using errcode = '22023';
  end if;

  insert into public.notification_settings (user_id) values (me) on conflict (user_id) do nothing;
  update public.notification_settings
  set reminder = case when p_kind = 'reminder' then p_on else reminder end,
      reveal = case when p_kind = 'reveal' then p_on else reveal end,
      friend_request = case when p_kind = 'friend_request' then p_on else friend_request end,
      request_accepted = case when p_kind = 'request_accepted' then p_on else request_accepted end,
      group_add = case when p_kind = 'group_add' then p_on else group_add end,
      comment = case when p_kind = 'comment' then p_on else comment end,
      golden_record = case when p_kind = 'golden_record' then p_on else golden_record end,
      mix = case when p_kind = 'mix' then p_on else mix end
  where notification_settings.user_id = me;
end;
$$;


ALTER FUNCTION "public"."set_notification_setting"("p_kind" "text", "p_on" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  new.updated_at := now();
  return new;
end;
$$;


ALTER FUNCTION "public"."set_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."setup_notifications"("p_vapid_public_key" "text", "p_vapid_private_key" "text", "p_cron_secret" "text", "p_site_url" "text") RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
declare
  report text := '';
  existing uuid;
begin
  if exists (select 1 from vault.decrypted_secrets where name = 'radia_vapid_private_key') then
    report := 'Notification keys: already there. ';
  else
    perform vault.create_secret(p_vapid_public_key, 'radia_vapid_public_key', 'Radia: public key for notifications');
    perform vault.create_secret(p_vapid_private_key, 'radia_vapid_private_key', 'Radia: private key for signing notifications');
    report := 'Notification keys: created. ';
  end if;

  if exists (select 1 from vault.decrypted_secrets where name = 'radia_cron_secret') then
    report := report || 'Timer password: already there. ';
  else
    perform vault.create_secret(p_cron_secret, 'radia_cron_secret', 'Radia: password the timer uses to call the app');
    report := report || 'Timer password: created. ';
  end if;

  if p_site_url is not null then
    if p_site_url !~ '^https://[a-z0-9.-]+$' then
      raise exception 'The site address should look like https://radia-omega.vercel.app' using errcode = '22023';
    end if;
    select id into existing from vault.decrypted_secrets where name = 'radia_site_url';
    if existing is null then
      perform vault.create_secret(p_site_url, 'radia_site_url', 'Radia: the app address the timer calls');
    else
      perform vault.update_secret(existing, p_site_url);
    end if;
    report := report || 'Timer calls: ' || p_site_url || '.';
  else
    report := report || 'Timer calls: none (no site address).';
  end if;
  return report;
end;
$_$;


ALTER FUNCTION "public"."setup_notifications"("p_vapid_public_key" "text", "p_vapid_private_key" "text", "p_cron_secret" "text", "p_site_url" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."song_pick_counts"("pick_ids" "uuid"[]) RETURNS TABLE("pick_id" "uuid", "this_week" integer, "before" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if cardinality(song_pick_counts.pick_ids) > 200 then
    raise exception 'At most 200 picks at a time' using errcode = '22023';
  end if;

  return query
  select
    post.id,
    (
      select count(distinct same.user_id)::integer
      from public.picks as same
      where same.spotify_track_id = post.spotify_track_id
        and same.reveal_at = post.reveal_at
    ),
    (
      select count(distinct earlier.user_id)::integer
      from public.picks as earlier
      where earlier.spotify_track_id = post.spotify_track_id
        and earlier.reveal_at < post.reveal_at
    )
  from public.picks as post
  where post.id = any (song_pick_counts.pick_ids)
    and post.reveal_at <= now()
    and post.user_id in (select private.my_people());
end;
$$;


ALTER FUNCTION "public"."song_pick_counts"("pick_ids" "uuid"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."song_pick_counts"("pick_ids" "uuid"[]) IS 'For each revealed pick the caller can see (at most 200 IDs): how many different people on Radia picked the same Spotify track that week, and in earlier weeks. Numbers only, never who; never counts an upcoming pick.';



CREATE OR REPLACE FUNCTION "public"."take_back_golden_record"("p_pick_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := (select auth.uid());
  revealed timestamptz;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;

  select mine.reveal_at into revealed
    from public.golden_records as mine
    where mine.user_id = me and mine.pick_id = p_pick_id;
  if revealed is null then
    return;
  end if;
  if now() >= revealed + interval '7 days' then
    raise exception 'That week is over.' using errcode = '55000';
  end if;

  delete from public.golden_records as mine
    where mine.user_id = me and mine.pick_id = p_pick_id;
end;
$$;


ALTER FUNCTION "public"."take_back_golden_record"("p_pick_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."take_back_golden_record"("p_pick_id" "uuid") IS 'Takes the caller''s golden record back from a pick, until 7 days after its reveal. Does nothing if it isn''t there.';



CREATE TABLE IF NOT EXISTS "public"."groups" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "colour" "text" NOT NULL,
    "invite_code" "text" NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "groups_colour_choice" CHECK (("colour" = ANY (ARRAY['coral'::"text", 'tangerine'::"text", 'amber'::"text", 'lime'::"text", 'mint'::"text", 'sky'::"text", 'blue'::"text", 'pink'::"text"]))),
    CONSTRAINT "groups_invite_code_format" CHECK (("invite_code" ~ '^[A-HJKMNP-Z2-9]{8}$'::"text")),
    CONSTRAINT "groups_name_length" CHECK (((("char_length"("name") >= 1) AND ("char_length"("name") <= 30)) AND ("btrim"("name") <> ''::"text")))
);


ALTER TABLE "public"."groups" OWNER TO "postgres";


COMMENT ON TABLE "public"."groups" IS 'Groups of friends. Members see each other''s songs, profiles and photos.';



COMMENT ON COLUMN "public"."groups"."created_by" IS 'The group''s creator, who can replace its code and remove members. If they leave, the longest-standing member takes over.';



CREATE TABLE IF NOT EXISTS "public"."profiles" (
    "id" "uuid" NOT NULL,
    "display_name" "text" NOT NULL,
    "avatar_url" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "preferences" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "name_confirmed" boolean DEFAULT true NOT NULL,
    "activity_score" numeric(4,1) DEFAULT 0 NOT NULL,
    "activity_score_updated_at" timestamp with time zone,
    CONSTRAINT "profiles_activity_score_range" CHECK ((("activity_score" >= (0)::numeric) AND ("activity_score" <= (100)::numeric))),
    CONSTRAINT "profiles_avatar_url_own_folder" CHECK ((("avatar_url" IS NULL) OR ("avatar_url" ~ (('^'::"text" || ("id")::"text") || '/[0-9a-f-]{36}\.(jpg|png|webp)$'::"text")))),
    CONSTRAINT "profiles_display_name_length" CHECK (((("char_length"("display_name") >= 1) AND ("char_length"("display_name") <= 30)) AND ("btrim"("display_name") <> ''::"text"))),
    CONSTRAINT "profiles_preferences_object" CHECK (("jsonb_typeof"("preferences") = 'object'::"text")),
    CONSTRAINT "profiles_preferences_size" CHECK (("octet_length"(("preferences")::"text") <= 4096))
);


ALTER TABLE "public"."profiles" OWNER TO "postgres";


COMMENT ON TABLE "public"."profiles" IS 'One row per person, created automatically when their account is made.';



COMMENT ON COLUMN "public"."profiles"."preferences" IS 'The owner''s preferences, as a JSON object (at most 4096 bytes). Readable and changeable only by the owner, through my_preferences() and set_my_preference().';



COMMENT ON COLUMN "public"."profiles"."name_confirmed" IS 'False for a new Google account until it confirms its name on /welcome. Only the server and database functions change it.';



COMMENT ON COLUMN "public"."profiles"."activity_score" IS 'How active the person was over the 28 days before the last refresh (0-100). Written only by refresh_activity_scores() (daily Cron); never readable through the Data API. Used inside friend_suggestions() for ranking, and shown to admins only by admin_users().';



COMMENT ON COLUMN "public"."profiles"."activity_score_updated_at" IS 'When refresh_activity_scores() last set activity_score. Not readable through the Data API.';



CREATE TABLE IF NOT EXISTS "public"."activity_days" (
    "user_id" "uuid" NOT NULL,
    "day" "date" NOT NULL,
    "visits" integer DEFAULT 0 NOT NULL,
    "last_seen_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "activity_days_visits_check" CHECK (("visits" >= 0))
);


ALTER TABLE "public"."activity_days" OWNER TO "postgres";


COMMENT ON TABLE "public"."activity_days" IS 'One row per person per Brisbane date they used the app: visits started that day (30+ minutes away starts a new one) and when they were last seen. Written only by record_visit().';



CREATE TABLE IF NOT EXISTS "public"."activity_hours" (
    "user_id" "uuid" NOT NULL,
    "day" "date" NOT NULL,
    "hour" smallint NOT NULL,
    CONSTRAINT "activity_hours_hour_check" CHECK ((("hour" >= 0) AND ("hour" <= 23)))
);


ALTER TABLE "public"."activity_hours" OWNER TO "postgres";


COMMENT ON TABLE "public"."activity_hours" IS 'The hours of each Brisbane date a person opened Radia or came back to it, once each. Written only by record_visit(); read only by admin_usage_heatmap().';



CREATE TABLE IF NOT EXISTS "public"."admins" (
    "user_id" "uuid" NOT NULL,
    "added_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."admins" OWNER TO "postgres";


COMMENT ON TABLE "public"."admins" IS 'Accounts that may open the admin centre (/admin). Managed only with the secret key, e.g. in the Table Editor.';



CREATE TABLE IF NOT EXISTS "public"."agent_chats" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "title" "text" NOT NULL,
    "started_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "last_message_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "answer_id" "uuid",
    "answer_started_at" timestamp with time zone,
    CONSTRAINT "agent_chats_check" CHECK ((("answer_id" IS NULL) = ("answer_started_at" IS NULL))),
    CONSTRAINT "agent_chats_title_check" CHECK ((("char_length"("title") >= 1) AND ("char_length"("title") <= 80)))
);


ALTER TABLE "public"."agent_chats" OWNER TO "postgres";


COMMENT ON TABLE "public"."agent_chats" IS 'The admins'' shared chats with Radia Agents. Written only by the agent_* functions, and deleted after 90 days without a message.';



CREATE TABLE IF NOT EXISTS "public"."agent_messages" (
    "chat_id" "uuid" NOT NULL,
    "position" integer NOT NULL,
    "role" "text" NOT NULL,
    "content" "jsonb" NOT NULL,
    "asked_by" "uuid",
    "microdollars" bigint,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "agent_messages_content_check" CHECK (("jsonb_typeof"("content") = 'array'::"text")),
    CONSTRAINT "agent_messages_microdollars_check" CHECK (("microdollars" >= 0)),
    CONSTRAINT "agent_messages_role_check" CHECK (("role" = ANY (ARRAY['user'::"text", 'assistant'::"text"])))
);


ALTER TABLE "public"."agent_messages" OWNER TO "postgres";


COMMENT ON TABLE "public"."agent_messages" IS 'Every message of a Radia Agents chat, in Claude''s own format, look-ups and their results included. Never changed once written.';



CREATE TABLE IF NOT EXISTS "public"."agent_plans" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "title" "text" NOT NULL,
    "plan" "text" NOT NULL,
    "chat_id" "uuid",
    "asked_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "agent_plans_plan_check" CHECK ((("char_length"("plan") >= 1) AND ("char_length"("plan") <= 20000))),
    CONSTRAINT "agent_plans_title_check" CHECK ((("char_length"("title") >= 1) AND ("char_length"("title") <= 100)))
);


ALTER TABLE "public"."agent_plans" OWNER TO "postgres";


COMMENT ON TABLE "public"."agent_plans" IS 'Feature plans saved from a Radia Agents chat. They stay when the chat is deleted.';



CREATE TABLE IF NOT EXISTS "public"."agent_pull_requests" (
    "number" integer NOT NULL,
    "title" "text" NOT NULL,
    "description" "text",
    "author" "text" NOT NULL,
    "labels" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "state" "text" NOT NULL,
    "opened_at" timestamp with time zone NOT NULL,
    "merged_at" timestamp with time zone,
    "updated_at" timestamp with time zone NOT NULL,
    CONSTRAINT "agent_pull_requests_check" CHECK ((("state" = 'merged'::"text") = ("merged_at" IS NOT NULL))),
    CONSTRAINT "agent_pull_requests_number_check" CHECK (("number" > 0)),
    CONSTRAINT "agent_pull_requests_state_check" CHECK (("state" = ANY (ARRAY['open'::"text", 'merged'::"text"])))
);


ALTER TABLE "public"."agent_pull_requests" OWNER TO "postgres";


COMMENT ON TABLE "public"."agent_pull_requests" IS 'Radia''s pull requests, copied from GitHub for Radia Agents: every merged one, and the team''s open ones. Written only by agent_save_sync().';



CREATE TABLE IF NOT EXISTS "public"."agent_recommendations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "report_id" "uuid" NOT NULL,
    "place" integer NOT NULL,
    "title" "text" NOT NULL,
    "what" "text" NOT NULL,
    "evidence" "text" NOT NULL,
    "measure" "text" NOT NULL,
    "check_on" "date" NOT NULL,
    "area" "text" NOT NULL,
    "effort" "text" NOT NULL,
    "confidence" "text" NOT NULL,
    "status" "text" DEFAULT 'open'::"text" NOT NULL,
    "note" "text",
    "decided_by" "uuid",
    "decided_at" timestamp with time zone,
    CONSTRAINT "agent_recommendations_area_check" CHECK (("area" = ANY (ARRAY['Product'::"text", 'Marketing'::"text", 'Outreach'::"text"]))),
    CONSTRAINT "agent_recommendations_confidence_check" CHECK (("confidence" = ANY (ARRAY['High'::"text", 'Medium'::"text", 'Low'::"text"]))),
    CONSTRAINT "agent_recommendations_effort_check" CHECK (("effort" = ANY (ARRAY['High'::"text", 'Medium'::"text", 'Low'::"text"]))),
    CONSTRAINT "agent_recommendations_note_check" CHECK (("char_length"("note") <= 500)),
    CONSTRAINT "agent_recommendations_status_check" CHECK (("status" = ANY (ARRAY['open'::"text", 'done'::"text", 'dropped'::"text"])))
);


ALTER TABLE "public"."agent_recommendations" OWNER TO "postgres";


COMMENT ON TABLE "public"."agent_recommendations" IS 'The actions suggested in each weekly report, and what the admins say became of them.';



CREATE TABLE IF NOT EXISTS "public"."agent_spending" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "purpose" "text" NOT NULL,
    "model" "text" NOT NULL,
    "microdollars" bigint NOT NULL,
    "set_aside_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "settled_at" timestamp with time zone,
    CONSTRAINT "agent_spending_microdollars_check" CHECK (("microdollars" >= 0)),
    CONSTRAINT "agent_spending_purpose_check" CHECK (("purpose" = ANY (ARRAY['chat'::"text", 'report'::"text"])))
);


ALTER TABLE "public"."agent_spending" OWNER TO "postgres";


COMMENT ON TABLE "public"."agent_spending" IS 'One row per Claude call Radia Agents makes: what it cost, or could cost at most until it reports back. Never what was asked. Written only by agent_set_aside() and agent_settle().';



CREATE TABLE IF NOT EXISTS "public"."app_settings" (
    "id" boolean DEFAULT true NOT NULL,
    "owner_id" "uuid",
    "auto_friend_owner" boolean DEFAULT true NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "mix_tracking_started_at" timestamp with time zone DEFAULT "now"(),
    "reveal_tracking_started_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "app_settings_one_row" CHECK ("id")
);


ALTER TABLE "public"."app_settings" OWNER TO "postgres";


COMMENT ON TABLE "public"."app_settings" IS 'Radia''s settings (one row). Edit them here; they take effect straight away.';



COMMENT ON COLUMN "public"."app_settings"."owner_id" IS 'The app owner''s account: their user id (see Authentication, Users).';



COMMENT ON COLUMN "public"."app_settings"."auto_friend_owner" IS 'true: everyone who signs up automatically becomes the owner''s friend. false: they don''t.';



COMMENT ON COLUMN "public"."app_settings"."mix_tracking_started_at" IS 'When Midweek Mix opens, listens and Spotify taps began to be recorded. Prompts that closed before it show "–" for them in the admin centre.';



COMMENT ON COLUMN "public"."app_settings"."reveal_tracking_started_at" IS 'When opening the reveal began to be recorded. Earlier reveals are left out of the admin centre''s reveal open rate.';



CREATE TABLE IF NOT EXISTS "public"."comment_likes" (
    "comment_id" "uuid" NOT NULL,
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."comment_likes" OWNER TO "postgres";


COMMENT ON TABLE "public"."comment_likes" IS 'Likes on comments on picks, replies included: one per person per comment. You read only your own; comment_like_counts() gives the numbers.';



CREATE TABLE IF NOT EXISTS "public"."comments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "pick_id" "uuid" NOT NULL,
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "body" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "parent_id" "uuid",
    "gif_id" "text",
    "gif_title" "text",
    "gif_width" integer,
    "gif_height" integer,
    CONSTRAINT "comments_body_length" CHECK ((("char_length"("body") <= 500) AND (("body" ~ '\S'::"text") OR ("gif_id" IS NOT NULL)))),
    CONSTRAINT "comments_gif_valid" CHECK (((("gif_id" IS NULL) AND ("gif_title" IS NULL) AND ("gif_width" IS NULL) AND ("gif_height" IS NULL)) OR (("gif_id" IS NOT NULL) AND ("gif_width" IS NOT NULL) AND ("gif_height" IS NOT NULL) AND ("gif_id" ~ '^[A-Za-z0-9]{1,64}$'::"text") AND (("gif_width" >= 1) AND ("gif_width" <= 4000)) AND (("gif_height" >= 1) AND ("gif_height" <= 4000)) AND (("gif_title" IS NULL) OR ("char_length"("gif_title") <= 200)))))
);


ALTER TABLE "public"."comments" OWNER TO "postgres";


COMMENT ON TABLE "public"."comments" IS 'Comments on revealed picks. Readable by everyone who can see the pick.';



COMMENT ON COLUMN "public"."comments"."parent_id" IS 'The original comment this one replies to (null for an original comment). Always an original comment on the same pick.';



COMMENT ON COLUMN "public"."comments"."gif_id" IS 'The GIPHY ID of the comment''s GIF (letters and digits only), or null. Radia keeps no copy: the GIF loads from GIPHY.';



COMMENT ON COLUMN "public"."comments"."gif_title" IS 'The GIF''s GIPHY title (its description for screen readers), at most 200 characters, or null.';



COMMENT ON COLUMN "public"."comments"."gif_width" IS 'The GIF''s width in pixels (1-4000), so it takes its space before it loads. Null without a GIF.';



COMMENT ON COLUMN "public"."comments"."gif_height" IS 'The GIF''s height in pixels (1-4000). Null without a GIF.';



CREATE TABLE IF NOT EXISTS "public"."feedback" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "sent_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "enjoyment" smallint,
    "ease" smallint,
    "recommend" smallint,
    "improvement" "text",
    "problem" "text",
    CONSTRAINT "feedback_answers_something" CHECK (("num_nonnulls"("enjoyment", "ease", "recommend", "improvement", "problem") > 0)),
    CONSTRAINT "feedback_ease_check" CHECK ((("ease" >= 1) AND ("ease" <= 5))),
    CONSTRAINT "feedback_enjoyment_check" CHECK ((("enjoyment" >= 1) AND ("enjoyment" <= 5))),
    CONSTRAINT "feedback_improvement_check" CHECK ((("char_length"("improvement") >= 1) AND ("char_length"("improvement") <= 1000))),
    CONSTRAINT "feedback_problem_check" CHECK ((("char_length"("problem") >= 1) AND ("char_length"("problem") <= 1000))),
    CONSTRAINT "feedback_recommend_check" CHECK ((("recommend" >= 0) AND ("recommend" <= 10)))
);


ALTER TABLE "public"."feedback" OWNER TO "postgres";


COMMENT ON TABLE "public"."feedback" IS 'Answers to the "Leave feedback" survey, one row per survey sent. Written only by send_feedback(), and read only by admins through admin_feedback() and admin_feedback_summary().';



CREATE TABLE IF NOT EXISTS "public"."friend_requests" (
    "from_id" "uuid" NOT NULL,
    "to_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "friend_requests_not_yourself" CHECK (("from_id" <> "to_id"))
);


ALTER TABLE "public"."friend_requests" OWNER TO "postgres";


COMMENT ON TABLE "public"."friend_requests" IS 'Friend requests waiting for an answer. Accepting one makes a friendship; declining or cancelling one just removes it.';



CREATE TABLE IF NOT EXISTS "public"."friend_suggestion_dismissals" (
    "user_id" "uuid" NOT NULL,
    "dismissed_id" "uuid" NOT NULL,
    "dismissed_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "friend_suggestion_dismissals_not_self" CHECK (("user_id" <> "dismissed_id"))
);


ALTER TABLE "public"."friend_suggestion_dismissals" OWNER TO "postgres";


COMMENT ON TABLE "public"."friend_suggestion_dismissals" IS 'People someone has dismissed from their friend suggestions, for good. Readable only by the person who dismissed; written only by dismiss_friend_suggestion().';



CREATE TABLE IF NOT EXISTS "public"."friendships" (
    "user_id" "uuid" NOT NULL,
    "friend_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "friendships_not_yourself" CHECK (("user_id" <> "friend_id"))
);


ALTER TABLE "public"."friendships" OWNER TO "postgres";


COMMENT ON TABLE "public"."friendships" IS 'Friendships are mutual, so each one is stored twice: once from each person''s side.';



CREATE TABLE IF NOT EXISTS "public"."golden_record_notifications" (
    "pick_id" "uuid" NOT NULL,
    "giver_id" "uuid" NOT NULL,
    "claimed_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."golden_record_notifications" OWNER TO "postgres";


COMMENT ON TABLE "public"."golden_record_notifications" IS 'Golden records already announced to the pick''s owner, so each giver is announced once per pick. Secret key only.';



CREATE TABLE IF NOT EXISTS "public"."golden_records" (
    "user_id" "uuid" NOT NULL,
    "reveal_at" timestamp with time zone NOT NULL,
    "pick_id" "uuid" NOT NULL,
    "first_given_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "chosen_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."golden_records" OWNER TO "postgres";


COMMENT ON TABLE "public"."golden_records" IS 'Each person''s favourite of a reveal''s songs, one per person per reveal. Written only by give_golden_record() and take_back_golden_record().';



CREATE TABLE IF NOT EXISTS "public"."group_members" (
    "group_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "joined_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."group_members" OWNER TO "postgres";


COMMENT ON TABLE "public"."group_members" IS 'Who is in each group.';



CREATE TABLE IF NOT EXISTS "public"."likes" (
    "pick_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."likes" OWNER TO "postgres";


COMMENT ON TABLE "public"."likes" IS 'Likes on picks: one per person per pick.';



CREATE TABLE IF NOT EXISTS "public"."mix_answers" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "prompt_id" "uuid" NOT NULL,
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "spotify_track_id" "text" NOT NULL,
    "track_name" "text" NOT NULL,
    "artist_name" "text" NOT NULL,
    "album_name" "text" NOT NULL,
    "album_art_url" "text",
    "spotify_url" "text" NOT NULL,
    "preview_url" "text",
    "album_colour" "text",
    "music" "jsonb",
    "caption" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "mix_answers_album_art_url_from_spotify" CHECK ((("char_length"("album_art_url") <= 1000) AND ("album_art_url" ~ '^https://([a-z0-9-]+\.)*(scdn\.co|spotifycdn\.com)/'::"text"))),
    CONSTRAINT "mix_answers_album_colour_hex" CHECK ((("album_colour" IS NULL) OR ("album_colour" ~ '^#[0-9a-f]{6}$'::"text"))),
    CONSTRAINT "mix_answers_album_name_length" CHECK (("char_length"("album_name") <= 500)),
    CONSTRAINT "mix_answers_artist_name_length" CHECK ((("char_length"("artist_name") >= 1) AND ("char_length"("artist_name") <= 1000))),
    CONSTRAINT "mix_answers_caption_length" CHECK (("char_length"("caption") <= 150)),
    CONSTRAINT "mix_answers_music_versioned_object" CHECK ((("music" IS NULL) OR (("jsonb_typeof"("music") = 'object'::"text") AND ("music" ? 'v'::"text") AND ("octet_length"(("music")::"text") <= 8192)))),
    CONSTRAINT "mix_answers_preview_url_from_apple" CHECK ((("preview_url" IS NULL) OR (("char_length"("preview_url") <= 1000) AND ("preview_url" ~ '^https://audio-ssl\.itunes\.apple\.com/'::"text")))),
    CONSTRAINT "mix_answers_spotify_track_id_format" CHECK (("spotify_track_id" ~ '^[0-9A-Za-z]{1,64}$'::"text")),
    CONSTRAINT "mix_answers_spotify_url_from_spotify" CHECK (("spotify_url" ~ '^https://open\.spotify\.com/track/[0-9A-Za-z]{1,64}$'::"text")),
    CONSTRAINT "mix_answers_track_name_length" CHECK ((("char_length"("track_name") >= 1) AND ("char_length"("track_name") <= 500)))
);


ALTER TABLE "public"."mix_answers" OWNER TO "postgres";


COMMENT ON TABLE "public"."mix_answers" IS 'One song per person per Midweek Mix prompt. Once the prompt has opened, the person''s own connections can read their answer, whether or not they have answered it.';



COMMENT ON COLUMN "public"."mix_answers"."music" IS 'The song''s details as versioned JSON, as in picks.music (see SongDetails in src/lib/music/schema.ts).';



CREATE TABLE IF NOT EXISTS "public"."mix_comment_likes" (
    "comment_id" "uuid" NOT NULL,
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."mix_comment_likes" OWNER TO "postgres";


COMMENT ON TABLE "public"."mix_comment_likes" IS 'Likes on comments on Midweek Mix answers, replies included: one per person per comment. You read only your own; mix_comment_like_counts() gives the numbers.';



CREATE TABLE IF NOT EXISTS "public"."mix_comments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "answer_id" "uuid" NOT NULL,
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "body" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "parent_id" "uuid",
    "gif_id" "text",
    "gif_title" "text",
    "gif_width" integer,
    "gif_height" integer,
    CONSTRAINT "mix_comments_body_length" CHECK ((("char_length"("body") <= 500) AND (("body" ~ '\S'::"text") OR ("gif_id" IS NOT NULL)))),
    CONSTRAINT "mix_comments_gif_valid" CHECK (((("gif_id" IS NULL) AND ("gif_title" IS NULL) AND ("gif_width" IS NULL) AND ("gif_height" IS NULL)) OR (("gif_id" IS NOT NULL) AND ("gif_width" IS NOT NULL) AND ("gif_height" IS NOT NULL) AND ("gif_id" ~ '^[A-Za-z0-9]{1,64}$'::"text") AND (("gif_width" >= 1) AND ("gif_width" <= 4000)) AND (("gif_height" >= 1) AND ("gif_height" <= 4000)) AND (("gif_title" IS NULL) OR ("char_length"("gif_title") <= 200)))))
);


ALTER TABLE "public"."mix_comments" OWNER TO "postgres";


COMMENT ON TABLE "public"."mix_comments" IS 'Comments on Midweek Mix answers. Readable if you can read the answer.';



COMMENT ON COLUMN "public"."mix_comments"."parent_id" IS 'The original comment this one replies to (null for an original comment). Always an original comment on the same answer.';



COMMENT ON COLUMN "public"."mix_comments"."gif_id" IS 'The GIPHY ID of the comment''s GIF (letters and digits only), or null. Radia keeps no copy: the GIF loads from GIPHY.';



COMMENT ON COLUMN "public"."mix_comments"."gif_title" IS 'The GIF''s GIPHY title (its description for screen readers), at most 200 characters, or null.';



COMMENT ON COLUMN "public"."mix_comments"."gif_width" IS 'The GIF''s width in pixels (1-4000). Null without a GIF.';



COMMENT ON COLUMN "public"."mix_comments"."gif_height" IS 'The GIF''s height in pixels (1-4000). Null without a GIF.';



CREATE TABLE IF NOT EXISTS "public"."mix_likes" (
    "answer_id" "uuid" NOT NULL,
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."mix_likes" OWNER TO "postgres";


COMMENT ON TABLE "public"."mix_likes" IS 'Likes on Midweek Mix answers: one per person per answer, never on your own. Readable if you can read the answer.';



CREATE TABLE IF NOT EXISTS "public"."mix_listens" (
    "user_id" "uuid" NOT NULL,
    "answer_id" "uuid" NOT NULL,
    "listened_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."mix_listens" OWNER TO "postgres";


COMMENT ON TABLE "public"."mix_listens" IS 'The first time each person heard a Midweek Mix answer''s preview (never their own). Written only by record_mix_listen().';



CREATE TABLE IF NOT EXISTS "public"."mix_opens" (
    "user_id" "uuid" NOT NULL,
    "prompt_id" "uuid" NOT NULL,
    "opened_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."mix_opens" OWNER TO "postgres";


COMMENT ON TABLE "public"."mix_opens" IS 'The first time each person opened the Midweek Mix while a prompt was taking answers. Written only by record_mix_open().';



CREATE TABLE IF NOT EXISTS "public"."mix_spotify_open_days" (
    "user_id" "uuid" NOT NULL,
    "prompt_id" "uuid" NOT NULL,
    "day" "date" NOT NULL,
    "opens" integer DEFAULT 0 NOT NULL,
    CONSTRAINT "mix_spotify_open_days_opens_check" CHECK ((("opens" >= 0) AND ("opens" <= 200)))
);


ALTER TABLE "public"."mix_spotify_open_days" OWNER TO "postgres";


COMMENT ON TABLE "public"."mix_spotify_open_days" IS '"Open in Spotify" taps in the Midweek Mix player, per person, prompt and Brisbane date (at most 200). Never which answer. Written only by record_mix_spotify_open().';



CREATE TABLE IF NOT EXISTS "public"."mix_views" (
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "answer_id" "uuid" NOT NULL,
    "viewed_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."mix_views" OWNER TO "postgres";


COMMENT ON TABLE "public"."mix_views" IS 'Which Midweek Mix answers each person has viewed, and when they first did. Readable only by that person.';



CREATE TABLE IF NOT EXISTS "public"."notification_settings" (
    "user_id" "uuid" NOT NULL,
    "reminder" boolean DEFAULT true NOT NULL,
    "reveal" boolean DEFAULT true NOT NULL,
    "friend_request" boolean DEFAULT true NOT NULL,
    "request_accepted" boolean DEFAULT true NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "comment" boolean DEFAULT true NOT NULL,
    "mix" boolean DEFAULT true NOT NULL,
    "golden_record" boolean DEFAULT true NOT NULL,
    "group_add" boolean DEFAULT true NOT NULL
);


ALTER TABLE "public"."notification_settings" OWNER TO "postgres";


COMMENT ON TABLE "public"."notification_settings" IS 'Which notifications each person wants. No row means all of them.';



CREATE TABLE IF NOT EXISTS "public"."personal_codes" (
    "user_id" "uuid" NOT NULL,
    "code" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "personal_codes_code_format" CHECK (("code" ~ '^[A-HJKMNP-Z2-9]{8}$'::"text"))
);


ALTER TABLE "public"."personal_codes" OWNER TO "postgres";


COMMENT ON TABLE "public"."personal_codes" IS 'Each person''s personal code. Entering it makes you their friend.';



CREATE TABLE IF NOT EXISTS "public"."picks" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "reveal_at" timestamp with time zone NOT NULL,
    "spotify_track_id" "text" NOT NULL,
    "track_name" "text" NOT NULL,
    "artist_name" "text" NOT NULL,
    "album_name" "text" NOT NULL,
    "album_art_url" "text",
    "spotify_url" "text" NOT NULL,
    "caption" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "preview_url" "text",
    "album_colour" "text",
    "music" "jsonb",
    CONSTRAINT "picks_album_art_url_from_spotify" CHECK ((("char_length"("album_art_url") <= 1000) AND ("album_art_url" ~ '^https://([a-z0-9-]+\.)*(scdn\.co|spotifycdn\.com)/'::"text"))),
    CONSTRAINT "picks_album_colour_hex" CHECK ((("album_colour" IS NULL) OR ("album_colour" ~ '^#[0-9a-f]{6}$'::"text"))),
    CONSTRAINT "picks_album_name_length" CHECK (("char_length"("album_name") <= 500)),
    CONSTRAINT "picks_artist_name_length" CHECK ((("char_length"("artist_name") >= 1) AND ("char_length"("artist_name") <= 1000))),
    CONSTRAINT "picks_caption_length" CHECK (("char_length"("caption") <= 150)),
    CONSTRAINT "picks_music_versioned_object" CHECK ((("music" IS NULL) OR (("jsonb_typeof"("music") = 'object'::"text") AND ("music" ? 'v'::"text") AND ("octet_length"(("music")::"text") <= 8192)))),
    CONSTRAINT "picks_preview_url_from_apple" CHECK ((("preview_url" IS NULL) OR (("char_length"("preview_url") <= 1000) AND ("preview_url" ~ '^https://audio-ssl\.itunes\.apple\.com/'::"text")))),
    CONSTRAINT "picks_spotify_track_id_format" CHECK (("spotify_track_id" ~ '^[0-9A-Za-z]{1,64}$'::"text")),
    CONSTRAINT "picks_spotify_url_from_spotify" CHECK (("spotify_url" ~ '^https://open\.spotify\.com/track/[0-9A-Za-z]{1,64}$'::"text")),
    CONSTRAINT "picks_track_name_length" CHECK ((("char_length"("track_name") >= 1) AND ("char_length"("track_name") <= 500)))
);


ALTER TABLE "public"."picks" OWNER TO "postgres";


COMMENT ON TABLE "public"."picks" IS 'One song per person per reveal. Hidden from everyone else until reveal_at.';



COMMENT ON COLUMN "public"."picks"."reveal_at" IS 'When this pick is revealed. It is visible to others, and locked, from this moment.';



COMMENT ON COLUMN "public"."picks"."preview_url" IS 'A 30-second preview from Apple (iTunes), found by matching the song. Empty if none was found.';



COMMENT ON COLUMN "public"."picks"."album_colour" IS 'The album cover''s main colour as #rrggbb (lower case), worked out when the pick is saved. The Feed tints the post with a dark version of it.';



COMMENT ON COLUMN "public"."picks"."music" IS 'The song''s details as versioned JSON (see SongDetails in src/lib/music/schema.ts). Null for picks saved before it existed.';



CREATE TABLE IF NOT EXISTS "public"."playback_days" (
    "user_id" "uuid" NOT NULL,
    "day" "date" NOT NULL,
    "plays" integer DEFAULT 0 NOT NULL,
    CONSTRAINT "playback_days_plays_check" CHECK ((("plays" >= 0) AND ("plays" <= 200)))
);


ALTER TABLE "public"."playback_days" OWNER TO "postgres";


COMMENT ON TABLE "public"."playback_days" IS 'One row per person per Brisbane date they played a preview: how many they started (at most 200 a day). Never which song. Written only by record_playback().';



CREATE TABLE IF NOT EXISTS "public"."post_listens" (
    "pick_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "first_listened_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."post_listens" OWNER TO "postgres";


COMMENT ON TABLE "public"."post_listens" IS 'Who has played a post''s preview: one row per listener per post, never the poster. Written only by record_post_listen(); read only as counts, by post_listen_counts().';



CREATE TABLE IF NOT EXISTS "public"."push_subscriptions" (
    "endpoint" "text" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "p256dh" "text" NOT NULL,
    "auth" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "push_subscriptions_sizes" CHECK ((("char_length"("endpoint") <= 2000) AND ("char_length"("p256dh") <= 200) AND ("char_length"("auth") <= 100)))
);


ALTER TABLE "public"."push_subscriptions" OWNER TO "postgres";


COMMENT ON TABLE "public"."push_subscriptions" IS 'Devices with notifications turned on: one row per phone or computer.';



CREATE TABLE IF NOT EXISTS "public"."reveal_opens" (
    "user_id" "uuid" NOT NULL,
    "reveal_at" timestamp with time zone NOT NULL,
    "opened_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."reveal_opens" OWNER TO "postgres";


COMMENT ON TABLE "public"."reveal_opens" IS 'When each picker''s Feed first showed a reveal''s picks. Only for reveals they picked for. Written only by record_reveal_open().';



CREATE TABLE IF NOT EXISTS "public"."sent_announcements" (
    "announcement" "text" NOT NULL,
    "sent_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "devices" integer,
    CONSTRAINT "sent_announcements_devices" CHECK (("devices" >= 0)),
    CONSTRAINT "sent_announcements_name" CHECK (("announcement" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::"text"))
);


ALTER TABLE "public"."sent_announcements" OWNER TO "postgres";


COMMENT ON TABLE "public"."sent_announcements" IS 'One-off announcements already sent (or being sent), one row each. Written before sending, so each goes out at most once.';



COMMENT ON COLUMN "public"."sent_announcements"."devices" IS 'How many devices it reached, filled in once sending finished. Empty while it''s being sent, or if sending stopped part way.';



CREATE TABLE IF NOT EXISTS "public"."sent_notifications" (
    "kind" "text" NOT NULL,
    "reveal_at" timestamp with time zone NOT NULL,
    "sent_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "sent_notifications_kind" CHECK (("kind" = ANY (ARRAY['reminder'::"text", 'reveal'::"text", 'last_call'::"text", 'mix_open'::"text", 'mix_closed'::"text"])))
);


ALTER TABLE "public"."sent_notifications" OWNER TO "postgres";


COMMENT ON TABLE "public"."sent_notifications" IS 'The scheduled notifications already sent: the reminder, reveal and last call (reveal_at is the reveal), and the Midweek Mix out and closed (reveal_at is the prompt''s opens_at).';



CREATE TABLE IF NOT EXISTS "public"."spotify_open_days" (
    "user_id" "uuid" NOT NULL,
    "day" "date" NOT NULL,
    "opens" integer DEFAULT 0 NOT NULL,
    CONSTRAINT "spotify_open_days_opens_check" CHECK ((("opens" >= 0) AND ("opens" <= 200)))
);


ALTER TABLE "public"."spotify_open_days" OWNER TO "postgres";


COMMENT ON TABLE "public"."spotify_open_days" IS 'One row per person per Brisbane date they tapped "Open in Spotify" on a post: how many times (at most 200 a day). Never which song or post. Written only by record_spotify_open().';



CREATE TABLE IF NOT EXISTS "public"."suggestion_friend_requests" (
    "user_id" "uuid" NOT NULL,
    "suggested_id" "uuid" NOT NULL,
    "requested_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "accepted_at" timestamp with time zone,
    CONSTRAINT "suggestion_friend_requests_accepted_after" CHECK ((("accepted_at" IS NULL) OR ("accepted_at" >= "requested_at"))),
    CONSTRAINT "suggestion_friend_requests_not_self" CHECK (("user_id" <> "suggested_id"))
);


ALTER TABLE "public"."suggestion_friend_requests" OWNER TO "postgres";


COMMENT ON TABLE "public"."suggestion_friend_requests" IS 'Friend requests sent with "Add friend" on a friend suggestion (one row per asker and person asked, the first time), and when they were accepted. Written only by request_friend_from_suggestion() and its trigger; read only by the admin_* functions, as counts.';



CREATE TABLE IF NOT EXISTS "public"."timings" (
    "id" bigint NOT NULL,
    "user_id" "uuid" NOT NULL,
    "kind" "text" NOT NULL,
    "ms" integer NOT NULL,
    "ok" boolean NOT NULL,
    "detail" "text",
    "recorded_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "timings_detail_check" CHECK (("detail" ~ '^[a-z0-9-]{1,32}$'::"text")),
    CONSTRAINT "timings_kind_check" CHECK (("kind" = ANY (ARRAY['song-search'::"text", 'people-search'::"text", 'preview-start'::"text", 'page-ttfb'::"text", 'page-fcp'::"text", 'page-lcp'::"text", 'song-search-server'::"text", 'people-search-server'::"text", 'deezer-preview-server'::"text"]))),
    CONSTRAINT "timings_ms_check" CHECK ((("ms" >= 0) AND ("ms" <= 120000)))
);


ALTER TABLE "public"."timings" OWNER TO "postgres";


COMMENT ON TABLE "public"."timings" IS 'How long searches, previews and page loads took (src/features/analytics/timings.ts). Written only by record_timings(); kept 90 days.';



ALTER TABLE "public"."timings" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."timings_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."unseen_group_adds" (
    "group_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL
);


ALTER TABLE "public"."unseen_group_adds" OWNER TO "postgres";


COMMENT ON TABLE "public"."unseen_group_adds" IS 'Groups a friend has added someone to, until they open the group. Written only by add_friends_to_group(); each person reads and clears only their own.';



ALTER TABLE ONLY "public"."activity_days"
    ADD CONSTRAINT "activity_days_pkey" PRIMARY KEY ("user_id", "day");



ALTER TABLE ONLY "public"."activity_hours"
    ADD CONSTRAINT "activity_hours_pkey" PRIMARY KEY ("user_id", "day", "hour");



ALTER TABLE ONLY "public"."admins"
    ADD CONSTRAINT "admins_pkey" PRIMARY KEY ("user_id");



ALTER TABLE ONLY "public"."agent_chats"
    ADD CONSTRAINT "agent_chats_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."agent_messages"
    ADD CONSTRAINT "agent_messages_pkey" PRIMARY KEY ("chat_id", "position");



ALTER TABLE ONLY "public"."agent_plans"
    ADD CONSTRAINT "agent_plans_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."agent_pull_requests"
    ADD CONSTRAINT "agent_pull_requests_pkey" PRIMARY KEY ("number");



ALTER TABLE ONLY "public"."agent_recommendations"
    ADD CONSTRAINT "agent_recommendations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."agent_recommendations"
    ADD CONSTRAINT "agent_recommendations_report_id_place_key" UNIQUE ("report_id", "place");



ALTER TABLE ONLY "public"."agent_reports"
    ADD CONSTRAINT "agent_reports_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."agent_reports"
    ADD CONSTRAINT "agent_reports_reveal_date_key" UNIQUE ("reveal_date");



ALTER TABLE ONLY "public"."agent_spending"
    ADD CONSTRAINT "agent_spending_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."app_settings"
    ADD CONSTRAINT "app_settings_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."comment_likes"
    ADD CONSTRAINT "comment_likes_pkey" PRIMARY KEY ("comment_id", "user_id");



ALTER TABLE ONLY "public"."comments"
    ADD CONSTRAINT "comments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."feedback"
    ADD CONSTRAINT "feedback_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."friend_requests"
    ADD CONSTRAINT "friend_requests_pkey" PRIMARY KEY ("from_id", "to_id");



ALTER TABLE ONLY "public"."friend_suggestion_dismissals"
    ADD CONSTRAINT "friend_suggestion_dismissals_pkey" PRIMARY KEY ("user_id", "dismissed_id");



ALTER TABLE ONLY "public"."friendships"
    ADD CONSTRAINT "friendships_pkey" PRIMARY KEY ("user_id", "friend_id");



ALTER TABLE ONLY "public"."golden_record_notifications"
    ADD CONSTRAINT "golden_record_notifications_pkey" PRIMARY KEY ("pick_id", "giver_id");



ALTER TABLE ONLY "public"."golden_records"
    ADD CONSTRAINT "golden_records_pkey" PRIMARY KEY ("user_id", "reveal_at");



ALTER TABLE ONLY "public"."group_members"
    ADD CONSTRAINT "group_members_pkey" PRIMARY KEY ("group_id", "user_id");



ALTER TABLE ONLY "public"."groups"
    ADD CONSTRAINT "groups_invite_code_unique" UNIQUE ("invite_code");



ALTER TABLE ONLY "public"."groups"
    ADD CONSTRAINT "groups_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."likes"
    ADD CONSTRAINT "likes_pkey" PRIMARY KEY ("pick_id", "user_id");



ALTER TABLE ONLY "public"."mix_answers"
    ADD CONSTRAINT "mix_answers_one_per_person_per_prompt" UNIQUE ("prompt_id", "user_id");



ALTER TABLE ONLY "public"."mix_answers"
    ADD CONSTRAINT "mix_answers_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."mix_comment_likes"
    ADD CONSTRAINT "mix_comment_likes_pkey" PRIMARY KEY ("comment_id", "user_id");



ALTER TABLE ONLY "public"."mix_comments"
    ADD CONSTRAINT "mix_comments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."mix_likes"
    ADD CONSTRAINT "mix_likes_pkey" PRIMARY KEY ("answer_id", "user_id");



ALTER TABLE ONLY "public"."mix_listens"
    ADD CONSTRAINT "mix_listens_pkey" PRIMARY KEY ("user_id", "answer_id");



ALTER TABLE ONLY "public"."mix_opens"
    ADD CONSTRAINT "mix_opens_pkey" PRIMARY KEY ("user_id", "prompt_id");



ALTER TABLE ONLY "public"."mix_prompts"
    ADD CONSTRAINT "mix_prompts_one_per_date" UNIQUE ("opens_on");



ALTER TABLE ONLY "public"."mix_prompts"
    ADD CONSTRAINT "mix_prompts_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."mix_spotify_open_days"
    ADD CONSTRAINT "mix_spotify_open_days_pkey" PRIMARY KEY ("user_id", "prompt_id", "day");



ALTER TABLE ONLY "public"."mix_views"
    ADD CONSTRAINT "mix_views_pkey" PRIMARY KEY ("user_id", "answer_id");



ALTER TABLE ONLY "public"."notification_settings"
    ADD CONSTRAINT "notification_settings_pkey" PRIMARY KEY ("user_id");



ALTER TABLE ONLY "public"."personal_codes"
    ADD CONSTRAINT "personal_codes_code_unique" UNIQUE ("code");



ALTER TABLE ONLY "public"."personal_codes"
    ADD CONSTRAINT "personal_codes_pkey" PRIMARY KEY ("user_id");



ALTER TABLE ONLY "public"."picks"
    ADD CONSTRAINT "picks_one_per_person_per_reveal" UNIQUE ("user_id", "reveal_at");



ALTER TABLE ONLY "public"."picks"
    ADD CONSTRAINT "picks_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."playback_days"
    ADD CONSTRAINT "playback_days_pkey" PRIMARY KEY ("user_id", "day");



ALTER TABLE ONLY "public"."post_listens"
    ADD CONSTRAINT "post_listens_pkey" PRIMARY KEY ("pick_id", "user_id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."push_subscriptions"
    ADD CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("endpoint");



ALTER TABLE ONLY "public"."reveal_opens"
    ADD CONSTRAINT "reveal_opens_pkey" PRIMARY KEY ("user_id", "reveal_at");



ALTER TABLE ONLY "public"."sent_announcements"
    ADD CONSTRAINT "sent_announcements_pkey" PRIMARY KEY ("announcement");



ALTER TABLE ONLY "public"."sent_notifications"
    ADD CONSTRAINT "sent_notifications_pkey" PRIMARY KEY ("kind", "reveal_at");



ALTER TABLE ONLY "public"."spotify_open_days"
    ADD CONSTRAINT "spotify_open_days_pkey" PRIMARY KEY ("user_id", "day");



ALTER TABLE ONLY "public"."suggestion_friend_requests"
    ADD CONSTRAINT "suggestion_friend_requests_pkey" PRIMARY KEY ("user_id", "suggested_id");



ALTER TABLE ONLY "public"."timings"
    ADD CONSTRAINT "timings_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."unseen_group_adds"
    ADD CONSTRAINT "unseen_group_adds_pkey" PRIMARY KEY ("group_id", "user_id");



CREATE INDEX "activity_days_day_idx" ON "public"."activity_days" USING "btree" ("day");



CREATE INDEX "activity_hours_day_idx" ON "public"."activity_hours" USING "btree" ("day");



CREATE INDEX "agent_chats_last_message_at_idx" ON "public"."agent_chats" USING "btree" ("last_message_at" DESC, "id");



CREATE INDEX "agent_plans_chat_id_idx" ON "public"."agent_plans" USING "btree" ("chat_id");



CREATE INDEX "agent_pull_requests_opened_at_idx" ON "public"."agent_pull_requests" USING "btree" ("opened_at" DESC, "number" DESC);



CREATE INDEX "agent_spending_set_aside_at_idx" ON "public"."agent_spending" USING "btree" ("set_aside_at");



CREATE INDEX "comment_likes_user_id_idx" ON "public"."comment_likes" USING "btree" ("user_id");



CREATE INDEX "comments_parent_id_idx" ON "public"."comments" USING "btree" ("parent_id");



CREATE INDEX "comments_pick_id_created_at_idx" ON "public"."comments" USING "btree" ("pick_id", "created_at");



CREATE INDEX "comments_user_id_idx" ON "public"."comments" USING "btree" ("user_id");



CREATE INDEX "feedback_sent_at_idx" ON "public"."feedback" USING "btree" ("sent_at" DESC, "id" DESC);



CREATE INDEX "feedback_user_id_sent_at_idx" ON "public"."feedback" USING "btree" ("user_id", "sent_at");



CREATE INDEX "friend_requests_to_id_idx" ON "public"."friend_requests" USING "btree" ("to_id");



CREATE INDEX "friend_suggestion_dismissals_dismissed_id_idx" ON "public"."friend_suggestion_dismissals" USING "btree" ("dismissed_id");



CREATE INDEX "friendships_friend_id_idx" ON "public"."friendships" USING "btree" ("friend_id");



CREATE INDEX "golden_record_notifications_giver_id_idx" ON "public"."golden_record_notifications" USING "btree" ("giver_id");



CREATE INDEX "golden_records_chosen_at_idx" ON "public"."golden_records" USING "btree" ("chosen_at");



CREATE INDEX "golden_records_pick_id_idx" ON "public"."golden_records" USING "btree" ("pick_id");



CREATE INDEX "golden_records_reveal_at_idx" ON "public"."golden_records" USING "btree" ("reveal_at");



CREATE INDEX "group_members_user_id_idx" ON "public"."group_members" USING "btree" ("user_id");



CREATE INDEX "groups_created_by_idx" ON "public"."groups" USING "btree" ("created_by");



CREATE INDEX "likes_user_id_idx" ON "public"."likes" USING "btree" ("user_id");



CREATE INDEX "mix_answers_user_id_idx" ON "public"."mix_answers" USING "btree" ("user_id");



CREATE INDEX "mix_comment_likes_user_id_idx" ON "public"."mix_comment_likes" USING "btree" ("user_id");



CREATE INDEX "mix_comments_answer_id_created_at_idx" ON "public"."mix_comments" USING "btree" ("answer_id", "created_at");



CREATE INDEX "mix_comments_parent_id_idx" ON "public"."mix_comments" USING "btree" ("parent_id");



CREATE INDEX "mix_comments_user_id_idx" ON "public"."mix_comments" USING "btree" ("user_id");



CREATE INDEX "mix_likes_user_id_idx" ON "public"."mix_likes" USING "btree" ("user_id");



CREATE INDEX "mix_listens_answer_id_idx" ON "public"."mix_listens" USING "btree" ("answer_id");



CREATE INDEX "mix_opens_prompt_id_idx" ON "public"."mix_opens" USING "btree" ("prompt_id");



CREATE INDEX "mix_prompts_opens_at_idx" ON "public"."mix_prompts" USING "btree" ("opens_at");



CREATE INDEX "mix_spotify_open_days_prompt_id_idx" ON "public"."mix_spotify_open_days" USING "btree" ("prompt_id");



CREATE INDEX "mix_views_answer_id_idx" ON "public"."mix_views" USING "btree" ("answer_id");



CREATE INDEX "picks_reveal_at_idx" ON "public"."picks" USING "btree" ("reveal_at");



CREATE INDEX "picks_spotify_track_id_reveal_at_idx" ON "public"."picks" USING "btree" ("spotify_track_id", "reveal_at");



CREATE INDEX "playback_days_day_idx" ON "public"."playback_days" USING "btree" ("day");



CREATE INDEX "post_listens_user_id_idx" ON "public"."post_listens" USING "btree" ("user_id");



CREATE UNIQUE INDEX "profiles_display_name_unique" ON "public"."profiles" USING "btree" ("lower"("display_name")) WHERE "name_confirmed";



CREATE INDEX "push_subscriptions_user_id_idx" ON "public"."push_subscriptions" USING "btree" ("user_id");



CREATE INDEX "reveal_opens_reveal_at_idx" ON "public"."reveal_opens" USING "btree" ("reveal_at");



CREATE INDEX "spotify_open_days_day_idx" ON "public"."spotify_open_days" USING "btree" ("day");



CREATE INDEX "suggestion_friend_requests_accepted_at_idx" ON "public"."suggestion_friend_requests" USING "btree" ("accepted_at") WHERE ("accepted_at" IS NOT NULL);



CREATE INDEX "suggestion_friend_requests_requested_at_idx" ON "public"."suggestion_friend_requests" USING "btree" ("requested_at");



CREATE INDEX "suggestion_friend_requests_suggested_id_idx" ON "public"."suggestion_friend_requests" USING "btree" ("suggested_id");



CREATE INDEX "timings_kind_recorded_at_idx" ON "public"."timings" USING "btree" ("kind", "recorded_at");



CREATE INDEX "timings_recorded_at_idx" ON "public"."timings" USING "btree" ("recorded_at");



CREATE INDEX "timings_user_id_idx" ON "public"."timings" USING "btree" ("user_id");



CREATE INDEX "unseen_group_adds_user_id_idx" ON "public"."unseen_group_adds" USING "btree" ("user_id");



CREATE OR REPLACE TRIGGER "app_settings_set_updated_at" BEFORE UPDATE ON "public"."app_settings" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "friend_requests_confirmed_only" BEFORE INSERT ON "public"."friend_requests" FOR EACH ROW EXECUTE FUNCTION "private"."refuse_unconfirmed_people"();



CREATE CONSTRAINT TRIGGER "friend_requests_mark_suggestion_accepted" AFTER DELETE ON "public"."friend_requests" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "private"."after_friend_request_removed"();



CREATE OR REPLACE TRIGGER "friendships_after_insert" AFTER INSERT ON "public"."friendships" FOR EACH ROW EXECUTE FUNCTION "private"."after_friendship_made"();



CREATE OR REPLACE TRIGGER "friendships_confirmed_only" BEFORE INSERT ON "public"."friendships" FOR EACH ROW EXECUTE FUNCTION "private"."refuse_unconfirmed_people"();



CREATE OR REPLACE TRIGGER "group_members_after_leave" AFTER DELETE ON "public"."group_members" FOR EACH ROW EXECUTE FUNCTION "private"."after_group_member_leaves"();



CREATE OR REPLACE TRIGGER "group_members_confirmed_only" BEFORE INSERT ON "public"."group_members" FOR EACH ROW EXECUTE FUNCTION "private"."refuse_unconfirmed_people"();



CREATE OR REPLACE TRIGGER "mix_answers_keep_song" BEFORE UPDATE ON "public"."mix_answers" FOR EACH ROW EXECUTE FUNCTION "private"."keep_mix_answer_song"();



CREATE OR REPLACE TRIGGER "mix_answers_set_updated_at" BEFORE UPDATE ON "public"."mix_answers" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "mix_prompts_fill_times" BEFORE INSERT OR UPDATE ON "public"."mix_prompts" FOR EACH ROW EXECUTE FUNCTION "private"."fill_mix_prompt_times"();



CREATE OR REPLACE TRIGGER "notification_settings_set_updated_at" BEFORE UPDATE ON "public"."notification_settings" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "picks_set_updated_at" BEFORE UPDATE ON "public"."picks" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE CONSTRAINT TRIGGER "profiles_settle_new" AFTER INSERT ON "public"."profiles" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "private"."settle_new_profile"();



ALTER TABLE ONLY "public"."activity_days"
    ADD CONSTRAINT "activity_days_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."activity_hours"
    ADD CONSTRAINT "activity_hours_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."admins"
    ADD CONSTRAINT "admins_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."agent_chats"
    ADD CONSTRAINT "agent_chats_started_by_fkey" FOREIGN KEY ("started_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."agent_messages"
    ADD CONSTRAINT "agent_messages_asked_by_fkey" FOREIGN KEY ("asked_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."agent_messages"
    ADD CONSTRAINT "agent_messages_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "public"."agent_chats"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."agent_plans"
    ADD CONSTRAINT "agent_plans_asked_by_fkey" FOREIGN KEY ("asked_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."agent_plans"
    ADD CONSTRAINT "agent_plans_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "public"."agent_chats"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."agent_recommendations"
    ADD CONSTRAINT "agent_recommendations_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."agent_recommendations"
    ADD CONSTRAINT "agent_recommendations_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "public"."agent_reports"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."app_settings"
    ADD CONSTRAINT "app_settings_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."comment_likes"
    ADD CONSTRAINT "comment_likes_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "public"."comments"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."comment_likes"
    ADD CONSTRAINT "comment_likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."comments"
    ADD CONSTRAINT "comments_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "public"."comments"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."comments"
    ADD CONSTRAINT "comments_pick_id_fkey" FOREIGN KEY ("pick_id") REFERENCES "public"."picks"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."comments"
    ADD CONSTRAINT "comments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."feedback"
    ADD CONSTRAINT "feedback_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."friend_requests"
    ADD CONSTRAINT "friend_requests_from_id_fkey" FOREIGN KEY ("from_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."friend_requests"
    ADD CONSTRAINT "friend_requests_to_id_fkey" FOREIGN KEY ("to_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."friend_suggestion_dismissals"
    ADD CONSTRAINT "friend_suggestion_dismissals_dismissed_id_fkey" FOREIGN KEY ("dismissed_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."friend_suggestion_dismissals"
    ADD CONSTRAINT "friend_suggestion_dismissals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."friendships"
    ADD CONSTRAINT "friendships_friend_id_fkey" FOREIGN KEY ("friend_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."friendships"
    ADD CONSTRAINT "friendships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."golden_record_notifications"
    ADD CONSTRAINT "golden_record_notifications_giver_id_fkey" FOREIGN KEY ("giver_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."golden_record_notifications"
    ADD CONSTRAINT "golden_record_notifications_pick_id_fkey" FOREIGN KEY ("pick_id") REFERENCES "public"."picks"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."golden_records"
    ADD CONSTRAINT "golden_records_pick_id_fkey" FOREIGN KEY ("pick_id") REFERENCES "public"."picks"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."golden_records"
    ADD CONSTRAINT "golden_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."group_members"
    ADD CONSTRAINT "group_members_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."group_members"
    ADD CONSTRAINT "group_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."groups"
    ADD CONSTRAINT "groups_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."likes"
    ADD CONSTRAINT "likes_pick_id_fkey" FOREIGN KEY ("pick_id") REFERENCES "public"."picks"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."likes"
    ADD CONSTRAINT "likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."mix_answers"
    ADD CONSTRAINT "mix_answers_prompt_id_fkey" FOREIGN KEY ("prompt_id") REFERENCES "public"."mix_prompts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."mix_answers"
    ADD CONSTRAINT "mix_answers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."mix_comment_likes"
    ADD CONSTRAINT "mix_comment_likes_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "public"."mix_comments"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."mix_comment_likes"
    ADD CONSTRAINT "mix_comment_likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."mix_comments"
    ADD CONSTRAINT "mix_comments_answer_id_fkey" FOREIGN KEY ("answer_id") REFERENCES "public"."mix_answers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."mix_comments"
    ADD CONSTRAINT "mix_comments_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "public"."mix_comments"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."mix_comments"
    ADD CONSTRAINT "mix_comments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."mix_likes"
    ADD CONSTRAINT "mix_likes_answer_id_fkey" FOREIGN KEY ("answer_id") REFERENCES "public"."mix_answers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."mix_likes"
    ADD CONSTRAINT "mix_likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."mix_listens"
    ADD CONSTRAINT "mix_listens_answer_id_fkey" FOREIGN KEY ("answer_id") REFERENCES "public"."mix_answers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."mix_listens"
    ADD CONSTRAINT "mix_listens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."mix_opens"
    ADD CONSTRAINT "mix_opens_prompt_id_fkey" FOREIGN KEY ("prompt_id") REFERENCES "public"."mix_prompts"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."mix_opens"
    ADD CONSTRAINT "mix_opens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."mix_spotify_open_days"
    ADD CONSTRAINT "mix_spotify_open_days_prompt_id_fkey" FOREIGN KEY ("prompt_id") REFERENCES "public"."mix_prompts"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."mix_spotify_open_days"
    ADD CONSTRAINT "mix_spotify_open_days_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."mix_views"
    ADD CONSTRAINT "mix_views_answer_id_fkey" FOREIGN KEY ("answer_id") REFERENCES "public"."mix_answers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."mix_views"
    ADD CONSTRAINT "mix_views_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."notification_settings"
    ADD CONSTRAINT "notification_settings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."personal_codes"
    ADD CONSTRAINT "personal_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."picks"
    ADD CONSTRAINT "picks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."playback_days"
    ADD CONSTRAINT "playback_days_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."post_listens"
    ADD CONSTRAINT "post_listens_pick_id_fkey" FOREIGN KEY ("pick_id") REFERENCES "public"."picks"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."post_listens"
    ADD CONSTRAINT "post_listens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_id_fkey" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."push_subscriptions"
    ADD CONSTRAINT "push_subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."reveal_opens"
    ADD CONSTRAINT "reveal_opens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."spotify_open_days"
    ADD CONSTRAINT "spotify_open_days_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."suggestion_friend_requests"
    ADD CONSTRAINT "suggestion_friend_requests_suggested_id_fkey" FOREIGN KEY ("suggested_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."suggestion_friend_requests"
    ADD CONSTRAINT "suggestion_friend_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."timings"
    ADD CONSTRAINT "timings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."unseen_group_adds"
    ADD CONSTRAINT "unseen_group_adds_group_id_user_id_fkey" FOREIGN KEY ("group_id", "user_id") REFERENCES "public"."group_members"("group_id", "user_id") ON DELETE CASCADE;



CREATE POLICY "Add your own pick before the reveal" ON "public"."picks" FOR INSERT TO "authenticated" WITH CHECK ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) AND ("reveal_at" > "now"())));



CREATE POLICY "Answer as yourself, while the prompt is open" ON "public"."mix_answers" FOR INSERT TO "authenticated" WITH CHECK ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."mix_prompts"
  WHERE (("mix_prompts"."id" = "mix_answers"."prompt_id") AND ("mix_prompts"."opens_at" <= "now"()) AND ("mix_prompts"."closes_at" > "now"()))))));



CREATE POLICY "Change your own pick before the reveal" ON "public"."picks" FOR UPDATE TO "authenticated" USING ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) AND ("reveal_at" > "now"()))) WITH CHECK ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) AND ("reveal_at" > "now"())));



CREATE POLICY "Clear your own once you've opened the group" ON "public"."unseen_group_adds" FOR DELETE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Comment as yourself, on answers you can see" ON "public"."mix_comments" FOR INSERT TO "authenticated" WITH CHECK ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."mix_answers"
  WHERE ("mix_answers"."id" = "mix_comments"."answer_id"))) AND (("parent_id" IS NULL) OR "private"."can_see_mix_comment_thread"("parent_id", "answer_id"))));



CREATE POLICY "Comment as yourself, on revealed picks you can see" ON "public"."comments" FOR INSERT TO "authenticated" WITH CHECK ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."picks"
  WHERE (("picks"."id" = "comments"."pick_id") AND ("picks"."reveal_at" <= "now"()) AND ("picks"."user_id" IN ( SELECT "private"."my_people"() AS "my_people"))))) AND (("parent_id" IS NULL) OR "private"."can_see_comment_thread"("parent_id", "pick_id"))));



CREATE POLICY "Delete your own comments, or any on your own pick" ON "public"."comments" FOR DELETE TO "authenticated" USING ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) OR (EXISTS ( SELECT 1
   FROM "public"."picks"
  WHERE (("picks"."id" = "comments"."pick_id") AND ("picks"."user_id" = ( SELECT "auth"."uid"() AS "uid")))))));



CREATE POLICY "Edit the caption of your own answer" ON "public"."mix_answers" FOR UPDATE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Like answers you can see, as yourself, except your own" ON "public"."mix_likes" FOR INSERT TO "authenticated" WITH CHECK ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."mix_answers"
  WHERE (("mix_answers"."id" = "mix_likes"."answer_id") AND ("mix_answers"."user_id" <> ( SELECT "auth"."uid"() AS "uid")))))));



CREATE POLICY "Like comments you can see, as yourself" ON "public"."comment_likes" FOR INSERT TO "authenticated" WITH CHECK ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."comments"
  WHERE ("comments"."id" = "comment_likes"."comment_id")))));



CREATE POLICY "Like comments you can see, as yourself" ON "public"."mix_comment_likes" FOR INSERT TO "authenticated" WITH CHECK ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."mix_comments"
  WHERE ("mix_comments"."id" = "mix_comment_likes"."comment_id")))));



CREATE POLICY "Like revealed picks you can see, as yourself, except your own" ON "public"."likes" FOR INSERT TO "authenticated" WITH CHECK ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."picks"
  WHERE (("picks"."id" = "likes"."pick_id") AND ("picks"."reveal_at" <= "now"()) AND ("picks"."user_id" <> ( SELECT "auth"."uid"() AS "uid")) AND ("picks"."user_id" IN ( SELECT "private"."my_people"() AS "my_people")))))));



CREATE POLICY "People can update their own profile" ON "public"."profiles" FOR UPDATE TO "authenticated" USING (("id" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK (("id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "People read their own dismissals" ON "public"."friend_suggestion_dismissals" FOR SELECT TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Record your own views, of answers you can see" ON "public"."mix_views" FOR INSERT TO "authenticated" WITH CHECK ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."mix_answers"
  WHERE ("mix_answers"."id" = "mix_views"."answer_id")))));



CREATE POLICY "Remove your own pick before the reveal" ON "public"."picks" FOR DELETE TO "authenticated" USING ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) AND ("reveal_at" > "now"())));



CREATE POLICY "See every comment on answers you can see" ON "public"."mix_comments" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."mix_answers"
  WHERE ("mix_answers"."id" = "mix_comments"."answer_id"))));



CREATE POLICY "See every comment on picks you can see" ON "public"."comments" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."picks"
  WHERE (("picks"."id" = "comments"."pick_id") AND ("picks"."reveal_at" <= "now"()) AND ("picks"."user_id" IN ( SELECT "private"."my_people"() AS "my_people"))))));



CREATE POLICY "See every like on answers you can see" ON "public"."mix_likes" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."mix_answers"
  WHERE ("mix_answers"."id" = "mix_likes"."answer_id"))));



CREATE POLICY "See every like on picks you can see" ON "public"."likes" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."picks"
  WHERE (("picks"."id" = "likes"."pick_id") AND (("picks"."user_id" = ( SELECT "auth"."uid"() AS "uid")) OR (("picks"."reveal_at" <= "now"()) AND ("picks"."user_id" IN ( SELECT "private"."my_people"() AS "my_people"))))))));



CREATE POLICY "See only your own views" ON "public"."mix_views" FOR SELECT TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "See prompts once they've opened" ON "public"."mix_prompts" FOR SELECT TO "authenticated" USING (("confirmed" AND ("opens_at" <= "now"())));



CREATE POLICY "See the friend requests you've sent or been sent" ON "public"."friend_requests" FOR SELECT TO "authenticated" USING ((("from_id" = ( SELECT "auth"."uid"() AS "uid")) OR ("to_id" = ( SELECT "auth"."uid"() AS "uid"))));



CREATE POLICY "See the groups you're in" ON "public"."groups" FOR SELECT TO "authenticated" USING (("id" IN ( SELECT "private"."my_group_ids"() AS "my_group_ids")));



CREATE POLICY "See the profiles of people you're connected to" ON "public"."profiles" FOR SELECT TO "authenticated" USING (("id" IN ( SELECT "private"."my_people"() AS "my_people")));



CREATE POLICY "See the groups you've just been added to" ON "public"."unseen_group_adds" FOR SELECT TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "See who's in your groups" ON "public"."group_members" FOR SELECT TO "authenticated" USING (("group_id" IN ( SELECT "private"."my_group_ids"() AS "my_group_ids")));



CREATE POLICY "See your own answers, and your people's once you may" ON "public"."mix_answers" FOR SELECT TO "authenticated" USING ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) OR (("user_id" IN ( SELECT "private"."my_people"() AS "my_people")) AND ("prompt_id" IN ( SELECT "private"."my_mix_prompt_ids"() AS "my_mix_prompt_ids")))));



CREATE POLICY "See your own devices" ON "public"."push_subscriptions" FOR SELECT TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "See your own friendships" ON "public"."friendships" FOR SELECT TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "See your own likes on comments" ON "public"."comment_likes" FOR SELECT TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "See your own likes on comments" ON "public"."mix_comment_likes" FOR SELECT TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "See your own notification settings" ON "public"."notification_settings" FOR SELECT TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "See your own personal code" ON "public"."personal_codes" FOR SELECT TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "See your own pick, and your people's once revealed" ON "public"."picks" FOR SELECT TO "authenticated" USING ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) OR (("reveal_at" <= "now"()) AND ("user_id" IN ( SELECT "private"."my_people"() AS "my_people")))));



CREATE POLICY "See your own, and every one on picks you can see" ON "public"."golden_records" FOR SELECT TO "authenticated" USING ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) OR (EXISTS ( SELECT 1
   FROM "public"."picks"
  WHERE (("picks"."id" = "golden_records"."pick_id") AND (("picks"."user_id" = ( SELECT "auth"."uid"() AS "uid")) OR (("picks"."reveal_at" <= "now"()) AND ("picks"."user_id" IN ( SELECT "private"."my_people"() AS "my_people")))))))));



CREATE POLICY "Unlike: remove your own likes" ON "public"."likes" FOR DELETE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Unlike: remove your own likes" ON "public"."mix_likes" FOR DELETE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Unlike: remove your own likes on comments" ON "public"."comment_likes" FOR DELETE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Unlike: remove your own likes on comments" ON "public"."mix_comment_likes" FOR DELETE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



ALTER TABLE "public"."activity_days" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."activity_hours" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."admins" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."agent_chats" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."agent_messages" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."agent_plans" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."agent_pull_requests" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."agent_recommendations" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."agent_reports" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."agent_spending" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."app_settings" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."comment_likes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."comments" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."feedback" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."friend_requests" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."friend_suggestion_dismissals" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."friendships" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."golden_record_notifications" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."golden_records" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."group_members" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."groups" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."likes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."mix_answers" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."mix_comment_likes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."mix_comments" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."mix_likes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."mix_listens" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."mix_opens" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."mix_prompts" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."mix_spotify_open_days" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."mix_views" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."notification_settings" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."personal_codes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."picks" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."playback_days" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."post_listens" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."profiles" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."push_subscriptions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."reveal_opens" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."sent_announcements" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."sent_notifications" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."spotify_open_days" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."suggestion_friend_requests" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."timings" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."unseen_group_adds" ENABLE ROW LEVEL SECURITY;


GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";
GRANT USAGE ON SCHEMA "public" TO "supabase_auth_admin";



GRANT ALL ON TABLE "public"."agent_reports" TO "service_role";



GRANT ALL ON TABLE "public"."mix_prompts" TO "service_role";
GRANT SELECT ON TABLE "public"."mix_prompts" TO "authenticated";



REVOKE ALL ON FUNCTION "public"."accept_friend_request"("p_person_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."accept_friend_request"("p_person_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."add_friend"("p_code" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."add_friend"("p_code" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."add_friends_to_group"("p_group_id" "uuid", "p_friend_ids" "uuid"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."add_friends_to_group"("p_group_id" "uuid", "p_friend_ids" "uuid"[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."add_friends_to_group"("p_group_id" "uuid", "p_friend_ids" "uuid"[]) TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_churn"("p_reveal_at" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_churn"("p_reveal_at" timestamp with time zone) TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_churn"("p_reveal_at" timestamp with time zone) TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_cohorts"("p_latest" timestamp with time zone, "p_weeks" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_cohorts"("p_latest" timestamp with time zone, "p_weeks" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_cohorts"("p_latest" timestamp with time zone, "p_weeks" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_confirm_mix_prompt"("p_opens_on" "date", "p_prompt" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_confirm_mix_prompt"("p_opens_on" "date", "p_prompt" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."admin_daily_activity"("p_from" "date", "p_to" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_daily_activity"("p_from" "date", "p_to" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_daily_activity"("p_from" "date", "p_to" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_daily_golden_records"("p_from" "date", "p_to" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_daily_golden_records"("p_from" "date", "p_to" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_daily_golden_records"("p_from" "date", "p_to" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_daily_playbacks"("p_from" "date", "p_to" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_daily_playbacks"("p_from" "date", "p_to" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_daily_playbacks"("p_from" "date", "p_to" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_daily_spotify_opens"("p_from" "date", "p_to" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_daily_spotify_opens"("p_from" "date", "p_to" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_daily_spotify_opens"("p_from" "date", "p_to" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_daily_suggestion_friends"("p_from" "date", "p_to" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_daily_suggestion_friends"("p_from" "date", "p_to" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_daily_suggestion_friends"("p_from" "date", "p_to" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_feedback"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_feedback"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."admin_feedback_summary"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_feedback_summary"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_feedback_summary"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_gif_comment_counts"("p_from" "date", "p_to" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_gif_comment_counts"("p_from" "date", "p_to" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_gif_comment_counts"("p_from" "date", "p_to" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_gif_comment_total"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_gif_comment_total"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_gif_comment_total"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_golden_record_months"("p_today" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_golden_record_months"("p_today" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_golden_record_months"("p_today" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_golden_record_weeks"("p_latest" timestamp with time zone, "p_weeks" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_golden_record_weeks"("p_latest" timestamp with time zone, "p_weeks" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_golden_record_weeks"("p_latest" timestamp with time zone, "p_weeks" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_mix_prompts"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_mix_prompts"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_mix_prompts"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_mix_schedule"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_mix_schedule"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."admin_mix_timeline"("p_prompt_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_mix_timeline"("p_prompt_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."admin_notification_stats"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_notification_stats"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_notification_stats"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_pick_rate"("p_reveal_at" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_pick_rate"("p_reveal_at" timestamp with time zone) TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_pick_rate"("p_reveal_at" timestamp with time zone) TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_playback_months"("p_today" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_playback_months"("p_today" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_playback_months"("p_today" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_retention_weeks"("p_latest" timestamp with time zone, "p_weeks" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_retention_weeks"("p_latest" timestamp with time zone, "p_weeks" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_retention_weeks"("p_latest" timestamp with time zone, "p_weeks" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_save_mix_draft"("p_opens_on" "date", "p_prompt" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_save_mix_draft"("p_opens_on" "date", "p_prompt" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."admin_spotify_open_months"("p_today" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_spotify_open_months"("p_today" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_spotify_open_months"("p_today" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_suggestion_friend_totals"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_suggestion_friend_totals"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_suggestion_friend_totals"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_timing_breakdown"("p_kind" "text", "p_since" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_timing_breakdown"("p_kind" "text", "p_since" timestamp with time zone) TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_timing_breakdown"("p_kind" "text", "p_since" timestamp with time zone) TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_timing_daily"("p_kind" "text", "p_from" "date", "p_to" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_timing_daily"("p_kind" "text", "p_from" "date", "p_to" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_timing_daily"("p_kind" "text", "p_from" "date", "p_to" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_timing_summary"("p_since" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_timing_summary"("p_since" timestamp with time zone) TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_timing_summary"("p_since" timestamp with time zone) TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_unconfirm_mix_prompt"("p_opens_on" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_unconfirm_mix_prompt"("p_opens_on" "date") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."admin_usage_heatmap"("p_from" "date", "p_to" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_usage_heatmap"("p_from" "date", "p_to" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_usage_heatmap"("p_from" "date", "p_to" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_user_totals"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_user_totals"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_user_totals"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_users"("p_latest" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_users"("p_latest" timestamp with time zone) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."agent_add_messages"("p_chat_id" "uuid", "p_answer_id" "uuid", "p_messages" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_add_messages"("p_chat_id" "uuid", "p_answer_id" "uuid", "p_messages" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_delete_chat"("p_chat_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_delete_chat"("p_chat_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."agent_delete_plan"("p_plan_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_delete_plan"("p_plan_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."agent_finish_answer"("p_chat_id" "uuid", "p_answer_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_finish_answer"("p_chat_id" "uuid", "p_answer_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_import_report"("p_reveal_date" "date", "p_published_at" timestamp with time zone, "p_figures" "jsonb", "p_words" "jsonb", "p_recommendations" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_import_report"("p_reveal_date" "date", "p_published_at" timestamp with time zone, "p_figures" "jsonb", "p_words" "jsonb", "p_recommendations" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_join_days"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_join_days"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_list_chats"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_list_chats"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."agent_list_chats"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_list_plans"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_list_plans"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."agent_list_plans"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_list_recommendations"("p_reveal_date" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_list_recommendations"("p_reveal_date" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."agent_list_recommendations"("p_reveal_date" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_list_reports"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_list_reports"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."agent_list_reports"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_mark_recommendation"("p_id" "uuid", "p_status" "text", "p_note" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_mark_recommendation"("p_id" "uuid", "p_status" "text", "p_note" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."agent_month_spending"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_month_spending"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."agent_month_spending"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_publish_report"("p_report_id" "uuid", "p_run_id" "uuid", "p_words" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_publish_report"("p_report_id" "uuid", "p_run_id" "uuid", "p_words" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_purge_chats"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_purge_chats"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_query"("p_sql" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_query"("p_sql" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."agent_query"("p_sql" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_read_chat"("p_chat_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_read_chat"("p_chat_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."agent_read_chat"("p_chat_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_read_pull_request"("p_number" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_read_pull_request"("p_number" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."agent_read_pull_request"("p_number" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_read_report"("p_reveal_date" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_read_report"("p_reveal_date" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."agent_read_report"("p_reveal_date" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_report_failed"("p_report_id" "uuid", "p_run_id" "uuid", "p_problem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_report_failed"("p_report_id" "uuid", "p_run_id" "uuid", "p_problem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_save_plan"("p_chat_id" "uuid", "p_asked_by" "uuid", "p_plan_id" "uuid", "p_title" "text", "p_plan" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_save_plan"("p_chat_id" "uuid", "p_asked_by" "uuid", "p_plan_id" "uuid", "p_title" "text", "p_plan" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_save_report_step"("p_report_id" "uuid", "p_run_id" "uuid", "p_figures" "jsonb", "p_messages" "jsonb", "p_microdollars" bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_save_report_step"("p_report_id" "uuid", "p_run_id" "uuid", "p_figures" "jsonb", "p_messages" "jsonb", "p_microdollars" bigint) TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_save_sync"("p_pull_requests" "jsonb", "p_remove" integer[], "p_read_at" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_save_sync"("p_pull_requests" "jsonb", "p_remove" integer[], "p_read_at" timestamp with time zone) TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_search_pull_requests"("p_words" "text", "p_state" "text", "p_from" "date", "p_to" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_search_pull_requests"("p_words" "text", "p_state" "text", "p_from" "date", "p_to" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."agent_search_pull_requests"("p_words" "text", "p_state" "text", "p_from" "date", "p_to" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_set_aside"("p_purpose" "text", "p_model" "text", "p_max_microdollars" bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_set_aside"("p_purpose" "text", "p_model" "text", "p_max_microdollars" bigint) TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_settle"("p_id" "uuid", "p_microdollars" bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_settle"("p_id" "uuid", "p_microdollars" bigint) TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_start_answer"("p_chat_id" "uuid", "p_asked_by" "uuid", "p_title" "text", "p_content" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_start_answer"("p_chat_id" "uuid", "p_asked_by" "uuid", "p_title" "text", "p_content" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_start_report"("p_reveal_at" timestamp with time zone, "p_origin" "text", "p_again" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_start_report"("p_reveal_at" timestamp with time zone, "p_origin" "text", "p_again" boolean) TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_sync_failed"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_sync_failed"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."agent_sync_status"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agent_sync_status"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."agent_sync_status"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."before_user_created"("event" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."before_user_created"("event" "jsonb") TO "supabase_auth_admin";
GRANT ALL ON FUNCTION "public"."before_user_created"("event" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."can_see_posts_of"("p_viewer" "uuid", "p_owner" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."can_see_posts_of"("p_viewer" "uuid", "p_owner" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."cancel_friend_request"("p_person_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cancel_friend_request"("p_person_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."check_code"("p_code" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_code"("p_code" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_code"("p_code" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."claim_golden_record_notifications"("p_now" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."claim_golden_record_notifications"("p_now" timestamp with time zone) TO "service_role";



REVOKE ALL ON FUNCTION "public"."comment_like_counts"("comment_ids" "uuid"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."comment_like_counts"("comment_ids" "uuid"[]) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."confirm_my_name"("p_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."confirm_my_name"("p_name" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."connect_new_account"("p_user_id" "uuid", "p_code" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."connect_new_account"("p_user_id" "uuid", "p_code" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_group"("p_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_group"("p_name" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."decline_friend_request"("p_person_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."decline_friend_request"("p_person_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."dismiss_friend_suggestion"("target" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."dismiss_friend_suggestion"("target" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."display_name_taken"("p_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."display_name_taken"("p_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."friend_lock_ins"("reveal" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."friend_lock_ins"("reveal" timestamp with time zone) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."friend_suggestions"("max_count" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."friend_suggestions"("max_count" integer) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."friends_to_add"("p_group_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."friends_to_add"("p_group_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."friends_to_add"("p_group_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."give_golden_record"("p_pick_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."give_golden_record"("p_pick_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."golden_record_counts"("pick_ids" "uuid"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."golden_record_counts"("pick_ids" "uuid"[]) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."group_lock_ins"("reveal" timestamp with time zone, "only_group" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."group_lock_ins"("reveal" timestamp with time zone, "only_group" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."group_streak"("p_group" "uuid", "latest" timestamp with time zone, "step" interval) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."group_streak"("p_group" "uuid", "latest" timestamp with time zone, "step" interval) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."handle_new_user"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "public"."has_sent_feedback"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."has_sent_feedback"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."is_admin"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_admin"() TO "anon";
GRANT ALL ON FUNCTION "public"."is_admin"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_admin"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."join_group"("p_code" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."join_group"("p_code" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."leave_group"("p_group_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."leave_group"("p_group_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."mix_answerers"("p_prompt_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."mix_answerers"("p_prompt_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."mix_comment_like_counts"("comment_ids" "uuid"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."mix_comment_like_counts"("comment_ids" "uuid"[]) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."mutual_friends"("p_person_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."mutual_friends"("p_person_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."my_friend_requests"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."my_friend_requests"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."my_group_streaks"("latest" timestamp with time zone, "step" interval) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."my_group_streaks"("latest" timestamp with time zone, "step" interval) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."my_preferences"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."my_preferences"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."new_group_code"("p_group_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."new_group_code"("p_group_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."new_personal_code"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."new_personal_code"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."notification_keys"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."notification_keys"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."password_reset_allowed"("p_email" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."password_reset_allowed"("p_email" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."people_cards"("person_ids" "uuid"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."people_cards"("person_ids" "uuid"[]) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."pick_streaks"("people" "uuid"[], "latest" timestamp with time zone, "step" interval) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."pick_streaks"("people" "uuid"[], "latest" timestamp with time zone, "step" interval) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."post_counts"("pick_ids" "uuid"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."post_counts"("pick_ids" "uuid"[]) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."post_listen_counts"("pick_ids" "uuid"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."post_listen_counts"("pick_ids" "uuid"[]) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."purge_old_timings"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."purge_old_timings"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."purge_unconfirmed_accounts"("p_older_than" interval) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."purge_unconfirmed_accounts"("p_older_than" interval) TO "service_role";



REVOKE ALL ON FUNCTION "public"."record_mix_listen"("p_answer_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."record_mix_listen"("p_answer_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."record_mix_open"("p_prompt_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."record_mix_open"("p_prompt_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."record_mix_spotify_open"("p_answer_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."record_mix_spotify_open"("p_answer_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."record_playback"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."record_playback"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."record_post_listen"("pick_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."record_post_listen"("pick_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."record_reveal_open"("p_reveal_at" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."record_reveal_open"("p_reveal_at" timestamp with time zone) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."record_spotify_open"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."record_spotify_open"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."record_timings"("p_events" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."record_timings"("p_events" "jsonb") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."record_visit"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."record_visit"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."refresh_activity_scores"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."refresh_activity_scores"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."release_golden_record_notifications"("p_pick_ids" "uuid"[], "p_giver_ids" "uuid"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."release_golden_record_notifications"("p_pick_ids" "uuid"[], "p_giver_ids" "uuid"[]) TO "service_role";



REVOKE ALL ON FUNCTION "public"."reminder_friends"("p_reveal_at" timestamp with time zone, "p_people" "uuid"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."reminder_friends"("p_reveal_at" timestamp with time zone, "p_people" "uuid"[]) TO "service_role";



REVOKE ALL ON FUNCTION "public"."remove_friend"("p_friend_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."remove_friend"("p_friend_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."remove_group_member"("p_group_id" "uuid", "p_member_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."remove_group_member"("p_group_id" "uuid", "p_member_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."remove_push_subscription"("p_endpoint" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."remove_push_subscription"("p_endpoint" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."request_friend_from_suggestion"("p_person_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."request_friend_from_suggestion"("p_person_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."save_push_subscription"("p_endpoint" "text", "p_p256dh" "text", "p_auth" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."save_push_subscription"("p_endpoint" "text", "p_p256dh" "text", "p_auth" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."search_people"("p_query" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."search_people"("p_query" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."send_feedback"("p_enjoyment" integer, "p_ease" integer, "p_recommend" integer, "p_improvement" "text", "p_problem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."send_feedback"("p_enjoyment" integer, "p_ease" integer, "p_recommend" integer, "p_improvement" "text", "p_problem" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."send_friend_request"("p_person_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."send_friend_request"("p_person_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."set_my_preference"("key" "text", "value" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."set_my_preference"("key" "text", "value" "jsonb") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."set_notification_setting"("p_kind" "text", "p_on" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."set_notification_setting"("p_kind" "text", "p_on" boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."setup_notifications"("p_vapid_public_key" "text", "p_vapid_private_key" "text", "p_cron_secret" "text", "p_site_url" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."setup_notifications"("p_vapid_public_key" "text", "p_vapid_private_key" "text", "p_cron_secret" "text", "p_site_url" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."song_pick_counts"("pick_ids" "uuid"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."song_pick_counts"("pick_ids" "uuid"[]) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."take_back_golden_record"("p_pick_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."take_back_golden_record"("p_pick_id" "uuid") TO "authenticated";



GRANT ALL ON TABLE "public"."groups" TO "service_role";
GRANT SELECT ON TABLE "public"."groups" TO "authenticated";



GRANT ALL ON TABLE "public"."profiles" TO "service_role";



GRANT SELECT("id") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT("display_name"),UPDATE("display_name") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT("avatar_url"),UPDATE("avatar_url") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT("created_at") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT("name_confirmed") ON TABLE "public"."profiles" TO "authenticated";



GRANT ALL ON TABLE "public"."activity_days" TO "service_role";



GRANT ALL ON TABLE "public"."activity_hours" TO "service_role";



GRANT ALL ON TABLE "public"."admins" TO "service_role";



GRANT ALL ON TABLE "public"."agent_chats" TO "service_role";



GRANT ALL ON TABLE "public"."agent_messages" TO "service_role";



GRANT ALL ON TABLE "public"."agent_plans" TO "service_role";



GRANT ALL ON TABLE "public"."agent_pull_requests" TO "service_role";



GRANT ALL ON TABLE "public"."agent_recommendations" TO "service_role";



GRANT ALL ON TABLE "public"."agent_spending" TO "service_role";



GRANT ALL ON TABLE "public"."app_settings" TO "service_role";



GRANT ALL ON TABLE "public"."comment_likes" TO "service_role";
GRANT SELECT,DELETE ON TABLE "public"."comment_likes" TO "authenticated";



GRANT INSERT("comment_id") ON TABLE "public"."comment_likes" TO "authenticated";



GRANT INSERT("user_id") ON TABLE "public"."comment_likes" TO "authenticated";



GRANT ALL ON TABLE "public"."comments" TO "service_role";
GRANT SELECT,INSERT,DELETE ON TABLE "public"."comments" TO "authenticated";



GRANT ALL ON TABLE "public"."feedback" TO "service_role";



GRANT ALL ON TABLE "public"."friend_requests" TO "service_role";
GRANT SELECT ON TABLE "public"."friend_requests" TO "authenticated";



GRANT ALL ON TABLE "public"."friend_suggestion_dismissals" TO "service_role";
GRANT SELECT ON TABLE "public"."friend_suggestion_dismissals" TO "authenticated";



GRANT ALL ON TABLE "public"."friendships" TO "service_role";
GRANT SELECT ON TABLE "public"."friendships" TO "authenticated";



GRANT ALL ON TABLE "public"."golden_record_notifications" TO "service_role";



GRANT ALL ON TABLE "public"."golden_records" TO "service_role";



GRANT SELECT("user_id") ON TABLE "public"."golden_records" TO "authenticated";



GRANT SELECT("reveal_at") ON TABLE "public"."golden_records" TO "authenticated";



GRANT SELECT("pick_id") ON TABLE "public"."golden_records" TO "authenticated";



GRANT SELECT("chosen_at") ON TABLE "public"."golden_records" TO "authenticated";



GRANT ALL ON TABLE "public"."group_members" TO "service_role";
GRANT SELECT ON TABLE "public"."group_members" TO "authenticated";



GRANT ALL ON TABLE "public"."likes" TO "service_role";
GRANT SELECT,INSERT,DELETE ON TABLE "public"."likes" TO "authenticated";



GRANT ALL ON TABLE "public"."mix_answers" TO "service_role";
GRANT SELECT ON TABLE "public"."mix_answers" TO "authenticated";



GRANT INSERT("prompt_id") ON TABLE "public"."mix_answers" TO "authenticated";



GRANT INSERT("user_id") ON TABLE "public"."mix_answers" TO "authenticated";



GRANT INSERT("spotify_track_id") ON TABLE "public"."mix_answers" TO "authenticated";



GRANT INSERT("track_name") ON TABLE "public"."mix_answers" TO "authenticated";



GRANT INSERT("artist_name") ON TABLE "public"."mix_answers" TO "authenticated";



GRANT INSERT("album_name") ON TABLE "public"."mix_answers" TO "authenticated";



GRANT INSERT("album_art_url") ON TABLE "public"."mix_answers" TO "authenticated";



GRANT INSERT("spotify_url") ON TABLE "public"."mix_answers" TO "authenticated";



GRANT INSERT("preview_url") ON TABLE "public"."mix_answers" TO "authenticated";



GRANT INSERT("album_colour") ON TABLE "public"."mix_answers" TO "authenticated";



GRANT INSERT("music") ON TABLE "public"."mix_answers" TO "authenticated";



GRANT INSERT("caption"),UPDATE("caption") ON TABLE "public"."mix_answers" TO "authenticated";



GRANT ALL ON TABLE "public"."mix_comment_likes" TO "service_role";
GRANT SELECT,DELETE ON TABLE "public"."mix_comment_likes" TO "authenticated";



GRANT INSERT("comment_id") ON TABLE "public"."mix_comment_likes" TO "authenticated";



GRANT INSERT("user_id") ON TABLE "public"."mix_comment_likes" TO "authenticated";



GRANT ALL ON TABLE "public"."mix_comments" TO "service_role";
GRANT SELECT ON TABLE "public"."mix_comments" TO "authenticated";



GRANT INSERT("answer_id") ON TABLE "public"."mix_comments" TO "authenticated";



GRANT INSERT("user_id") ON TABLE "public"."mix_comments" TO "authenticated";



GRANT INSERT("body") ON TABLE "public"."mix_comments" TO "authenticated";



GRANT INSERT("parent_id") ON TABLE "public"."mix_comments" TO "authenticated";



GRANT INSERT("gif_id") ON TABLE "public"."mix_comments" TO "authenticated";



GRANT INSERT("gif_title") ON TABLE "public"."mix_comments" TO "authenticated";



GRANT INSERT("gif_width") ON TABLE "public"."mix_comments" TO "authenticated";



GRANT INSERT("gif_height") ON TABLE "public"."mix_comments" TO "authenticated";



GRANT ALL ON TABLE "public"."mix_likes" TO "service_role";
GRANT SELECT,DELETE ON TABLE "public"."mix_likes" TO "authenticated";



GRANT INSERT("answer_id") ON TABLE "public"."mix_likes" TO "authenticated";



GRANT INSERT("user_id") ON TABLE "public"."mix_likes" TO "authenticated";



GRANT ALL ON TABLE "public"."mix_listens" TO "service_role";



GRANT ALL ON TABLE "public"."mix_opens" TO "service_role";



GRANT ALL ON TABLE "public"."mix_spotify_open_days" TO "service_role";



GRANT ALL ON TABLE "public"."mix_views" TO "service_role";
GRANT SELECT ON TABLE "public"."mix_views" TO "authenticated";



GRANT INSERT("user_id") ON TABLE "public"."mix_views" TO "authenticated";



GRANT INSERT("answer_id") ON TABLE "public"."mix_views" TO "authenticated";



GRANT ALL ON TABLE "public"."notification_settings" TO "service_role";
GRANT SELECT ON TABLE "public"."notification_settings" TO "authenticated";



GRANT ALL ON TABLE "public"."personal_codes" TO "service_role";
GRANT SELECT ON TABLE "public"."personal_codes" TO "authenticated";



GRANT ALL ON TABLE "public"."picks" TO "service_role";
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE "public"."picks" TO "authenticated";



GRANT ALL ON TABLE "public"."playback_days" TO "service_role";



GRANT ALL ON TABLE "public"."post_listens" TO "service_role";



GRANT ALL ON TABLE "public"."push_subscriptions" TO "service_role";
GRANT SELECT ON TABLE "public"."push_subscriptions" TO "authenticated";



GRANT ALL ON TABLE "public"."reveal_opens" TO "service_role";



GRANT ALL ON TABLE "public"."sent_announcements" TO "service_role";



GRANT ALL ON TABLE "public"."sent_notifications" TO "service_role";



GRANT ALL ON TABLE "public"."spotify_open_days" TO "service_role";



GRANT ALL ON TABLE "public"."suggestion_friend_requests" TO "service_role";



GRANT ALL ON TABLE "public"."timings" TO "service_role";



GRANT UPDATE ON SEQUENCE "public"."timings_id_seq" TO "anon";
GRANT UPDATE ON SEQUENCE "public"."timings_id_seq" TO "authenticated";
GRANT UPDATE ON SEQUENCE "public"."timings_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."unseen_group_adds" TO "service_role";
GRANT SELECT,DELETE ON TABLE "public"."unseen_group_adds" TO "authenticated";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT UPDATE ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT UPDATE ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT UPDATE ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLES TO "service_role";







