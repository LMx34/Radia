-- The Midweek Mix prompt schedule: admins plan prompts on the admin centre's
-- Midweek Mix page instead of adding them by hand in the Table Editor.
--
-- A prompt is now a draft or confirmed, and only confirmed prompts are ever
-- released. Everything that decided whether a prompt was out by its opening
-- time alone also asks whether it's confirmed.
--
-- Prompts already here become confirmed, and so does any prompt added without
-- saying otherwise (by hand, or by the test scripts), so nothing planned or
-- past changes.
alter table public.mix_prompts
  add column confirmed boolean not null default true;

comment on column public.mix_prompts.confirmed is
  'Whether it will be released. A draft (false) never is, whatever its date. Admins change it on the admin centre''s Midweek Mix page.';
comment on table public.mix_prompts is
  'Midweek Mix prompts, one per week. Planned on the admin centre''s Midweek Mix page. To add one by hand, fill in only opens_on (a Tuesday) and prompt. Hidden from everyone until opens_at, and for good while it''s a draft.';


-- ===========================================================================
-- Drafts are never released
-- ===========================================================================

-- Answering follows: the rule for adding an answer reads mix_prompts as the
-- person answering, so it only finds prompts they can see.
alter policy "See prompts once they've opened"
  on public.mix_prompts
  using (confirmed and opens_at <= now());

-- The functions below are replaced, so they keep their grants. Each gains only
-- the "confirmed" condition.
create or replace function private.my_mix_prompt_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select mix_prompts.id
  from public.mix_prompts
  where mix_prompts.confirmed and mix_prompts.opens_at <= now()
$$;

create or replace function public.record_mix_open(p_prompt_id uuid)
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

create or replace function public.admin_mix_prompts()
returns table (
  prompt_id uuid,
  opens_on date,
  prompt text,
  opens_at timestamptz,
  closes_at timestamptz,
  tracking text,
  eligible integer,
  answers integer,
  opened integer,
  viewers_who_opened integer,
  views integer,
  listens integer,
  comments integer,
  commenters integer,
  spotify_opens integer,
  answers_day_1 integer,
  answers_day_2 integer,
  answers_day_3 integer,
  answers_day_4 integer,
  answers_final_6h integer,
  avg_views_per_answer numeric,
  avg_reach_percent numeric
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
  perform private.require_admin();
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

create or replace function public.admin_mix_timeline(p_prompt_id uuid)
returns table (hour timestamptz, opens integer, answers integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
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

-- The weekly report. Also only the condition is new.
create or replace view reporting.mix_weeks as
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
    where prompt.confirmed and prompt.closes_at <= now();


-- ===========================================================================
-- The schedule. Dates can't be changed by any of these: a week's are always
-- its Tuesday 00:00:00 to Friday 23:59:59, Brisbane time, unless the prompt
-- was stored with times of its own.
-- ===========================================================================

-- This week's Tuesday: the latest one on or before today, in Brisbane.
create function private.mix_this_tuesday()
returns date
language sql
stable
set search_path = ''
as $$
  select today - (extract(isodow from today)::integer + 5) % 7
    from (select (now() at time zone 'Australia/Brisbane')::date as today) as brisbane
$$;

-- When a week with no prompt yet would open and close. The same times as
-- private.fill_mix_prompt_times() gives a new prompt: change both together.
create function private.mix_week_times(p_opens_on date)
returns table (opens_at timestamptz, closes_at timestamptz)
language sql
immutable
set search_path = ''
as $$
  select (p_opens_on + time '00:00:00') at time zone 'Australia/Brisbane',
         (p_opens_on + 3 + time '23:59:59') at time zone 'Australia/Brisbane'
$$;

-- Trimmed, with line breaks as spaces; '' for a blank prompt or none.
create function private.tidy_mix_prompt(p_prompt text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  words text := regexp_replace(regexp_replace(coalesce(p_prompt, ''), '(\r\n|\r|\n)', ' ', 'g'), '^\s+|\s+$', '', 'g');
begin
  if char_length(words) > 200 then
    raise exception 'A prompt is at most 200 characters' using errcode = '22023';
  end if;
  return words;
end;
$$;

-- The stored prompt for a week an admin is about to change, locked until they
-- have, so two admins' changes to one week can't cross. Empty if there's none,
-- which is refused unless the week is on the schedule. A stored prompt is
-- allowed whatever its date: its own times decide what can be done with it.
create function private.mix_prompt_to_change(p_opens_on date)
returns public.mix_prompts
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  found_prompt public.mix_prompts;
  this_tuesday date := private.mix_this_tuesday();
begin
  perform private.require_admin();
  perform pg_advisory_xact_lock(hashtextextended('mix_prompts:' || coalesce(p_opens_on::text, ''), 0));

  select * into found_prompt from public.mix_prompts where mix_prompts.opens_on = p_opens_on for update;
  if found_prompt.id is null
     and (p_opens_on is null
          or not isfinite(p_opens_on)
          or extract(isodow from p_opens_on) <> 2
          or p_opens_on not between this_tuesday and this_tuesday + 56) then
    raise exception 'That week isn''t on the schedule' using errcode = '22023';
  end if;
  return found_prompt;
end;
$$;

create function public.admin_mix_schedule()
returns table (
  opens_on date,
  opens_at timestamptz,
  closes_at timestamptz,
  prompt text,
  confirmed boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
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

comment on function public.admin_mix_schedule() is
  'Admins only: this week''s Midweek Mix and the next 8, each with its times, its prompt (null if nobody has written one) and whether it''s confirmed.';

create function public.admin_save_mix_draft(p_opens_on date, p_prompt text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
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

comment on function public.admin_save_mix_draft(date, text) is
  'Admins only: saves a week''s draft prompt, or clears it if the words are blank. Refuses a date off the schedule or over 200 characters (22023), and a week that''s confirmed or has closed (55000).';

create function public.admin_confirm_mix_prompt(p_opens_on date, p_prompt text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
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

comment on function public.admin_confirm_mix_prompt(date, text) is
  'Admins only: saves these words as a week''s prompt and confirms it. If its Tuesday has started it opens at once. Refuses a date off the schedule, a blank prompt or over 200 characters (22023), and a week that''s confirmed with other words or has closed (55000).';

create function public.admin_unconfirm_mix_prompt(p_opens_on date)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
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

comment on function public.admin_unconfirm_mix_prompt(date) is
  'Admins only: moves a confirmed prompt back to draft, keeping its words. Refuses one that has opened (55000) and a date off the schedule (22023).';

revoke all on function
  private.mix_this_tuesday(),
  private.mix_week_times(date),
  private.tidy_mix_prompt(text),
  private.mix_prompt_to_change(date)
from public, anon, authenticated;
revoke all on function
  public.admin_mix_schedule(),
  public.admin_save_mix_draft(date, text),
  public.admin_confirm_mix_prompt(date, text),
  public.admin_unconfirm_mix_prompt(date)
from public, anon;
grant execute on function
  public.admin_mix_schedule(),
  public.admin_save_mix_draft(date, text),
  public.admin_confirm_mix_prompt(date, text),
  public.admin_unconfirm_mix_prompt(date)
to authenticated;

-- Let the Data API see the new column and functions straight away.
notify pgrst, 'reload schema';
