-- Midweek Mix metrics for the admin centre (/admin/mix).
--
-- - mix_opens: who opened the mix pop-out while a prompt was taking answers,
--   once per person per prompt (the first time). Written only by
--   record_mix_open().
-- - mix_listens: whose answer's preview each person heard in the mix
--   player, once per person per answer (the first time), never their own.
--   Written only by record_mix_listen().
-- - mix_spotify_open_days: "Open in Spotify" taps in the mix player, per
--   person, prompt and Brisbane date (at most 200). Written only by
--   record_mix_spotify_open().
-- - app_settings.mix_tracking_started_at: when this tracking began (the
--   moment this migration ran), so prompts before it show "–".
-- - admin_mix_prompts() and admin_mix_timeline(p_prompt_id): the page's
--   figures, admins only, counts only.
-- - admin_users() gains mix_answers and mix_listens.
--
-- Nobody reads or writes the three tables through the API, their own rows
-- included (as with playback_days).

-- --- Tables ------------------------------------------------------------------------

create table public.mix_opens (
  user_id uuid not null references public.profiles (id) on delete cascade,
  prompt_id uuid not null references public.mix_prompts (id) on delete cascade,
  opened_at timestamptz not null default now(),
  primary key (user_id, prompt_id)
);

comment on table public.mix_opens is
  'The first time each person opened the Midweek Mix while a prompt was taking answers. Written only by record_mix_open().';

create index mix_opens_prompt_id_idx on public.mix_opens (prompt_id);

create table public.mix_listens (
  user_id uuid not null references public.profiles (id) on delete cascade,
  answer_id uuid not null references public.mix_answers (id) on delete cascade,
  listened_at timestamptz not null default now(),
  primary key (user_id, answer_id)
);

comment on table public.mix_listens is
  'The first time each person heard a Midweek Mix answer''s preview (never their own). Written only by record_mix_listen().';

create index mix_listens_answer_id_idx on public.mix_listens (answer_id);

create table public.mix_spotify_open_days (
  user_id uuid not null references public.profiles (id) on delete cascade,
  prompt_id uuid not null references public.mix_prompts (id) on delete cascade,
  day date not null, -- the date in Australia/Brisbane
  opens integer not null default 0 check (opens between 0 and 200),
  primary key (user_id, prompt_id, day)
);

comment on table public.mix_spotify_open_days is
  '"Open in Spotify" taps in the Midweek Mix player, per person, prompt and Brisbane date (at most 200). Never which answer. Written only by record_mix_spotify_open().';

create index mix_spotify_open_days_prompt_id_idx on public.mix_spotify_open_days (prompt_id);

alter table public.mix_opens enable row level security;
alter table public.mix_listens enable row level security;
alter table public.mix_spotify_open_days enable row level security;
revoke all on table public.mix_opens, public.mix_listens, public.mix_spotify_open_days from anon, authenticated;
grant all on table public.mix_opens, public.mix_listens, public.mix_spotify_open_days to service_role;

alter table public.app_settings
  add column mix_tracking_started_at timestamptz default now();

comment on column public.app_settings.mix_tracking_started_at is
  'When Midweek Mix opens, listens and Spotify taps began to be recorded. Prompts that closed before it show "–" for them in the admin centre.';

-- --- Recording -------------------------------------------------------------------

-- The mix pop-out was opened (POST /api/mix-events). Keeps the caller's first
-- open of a prompt that's taking answers now; anything else is ignored.
create function public.record_mix_open(p_prompt_id uuid)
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
        and prompts.opens_at <= now()
        and prompts.closes_at > now()
    on conflict (user_id, prompt_id) do nothing;
end;
$$;

comment on function public.record_mix_open(uuid) is
  'Records the caller''s first open of a Midweek Mix prompt that is taking answers. Ignores any other prompt.';

-- An answer the caller may read under the mix's own rules (connected to its
-- owner, and the prompt closed or answered by the caller), never their own.
create function private.mix_answer_heard_by_me(p_answer_id uuid)
returns table (answer_id uuid, prompt_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select answers.id, answers.prompt_id
    from public.mix_answers as answers
    where answers.id = p_answer_id
      and answers.user_id <> (select auth.uid())
      and answers.user_id in (select private.my_people())
      and answers.prompt_id in (select private.my_mix_prompt_ids())
$$;

revoke all on function private.mix_answer_heard_by_me(uuid) from public, anon, authenticated;

-- An answer's preview started playing in the mix player. Keeps the caller's
-- first listen of an answer they may read; anything else is ignored.
create function public.record_mix_listen(p_answer_id uuid)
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

  insert into public.mix_listens (user_id, answer_id)
    select me, heard.answer_id from private.mix_answer_heard_by_me(p_answer_id) as heard
    on conflict (user_id, answer_id) do nothing;
end;
$$;

comment on function public.record_mix_listen(uuid) is
  'Records the caller''s first listen of a Midweek Mix answer they may read (never their own).';

-- "Open in Spotify" was tapped in the mix player. Adds 1 to the caller's
-- count for the answer's prompt and today's Brisbane date, up to 200, for an
-- answer they may read (their own included); anything else is ignored.
create function public.record_mix_spotify_open(p_answer_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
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

comment on function public.record_mix_spotify_open(uuid) is
  'Adds 1 to the caller''s mix Spotify opens for the answer''s prompt and today (Brisbane), up to 200, for an answer they may read.';

revoke all on function public.record_mix_open(uuid) from public, anon;
revoke all on function public.record_mix_listen(uuid) from public, anon;
revoke all on function public.record_mix_spotify_open(uuid) from public, anon;
grant execute on function public.record_mix_open(uuid) to authenticated;
grant execute on function public.record_mix_listen(uuid) to authenticated;
grant execute on function public.record_mix_spotify_open(uuid) to authenticated;

-- --- The admin centre ---------------------------------------------------------------

-- One row per prompt that has opened, oldest first, with its figures.
--   tracking     'none' if it closed before tracking began, 'partial' if it
--                was open then, otherwise 'full'
--   eligible     accounts that existed when it closed (so far, while open)
--   opened       people with an open or an answer
--   views        views of answers, not counting people viewing their own
--   avg_reach_percent  the average, over answers whose answerer has
--                connections, of the share of those connections who viewed it
create function public.admin_mix_prompts()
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
               and (answered.created_at at time zone 'Australia/Brisbane')::date - prompts.opens_on >= 2)::integer,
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
      where prompts.opens_at <= now()
      order by prompts.opens_at, prompts.id;
end;
$$;

comment on function public.admin_mix_prompts() is
  'Admins only: one row per opened Midweek Mix prompt with its counts and rates. Never songs, captions, comment text or who did what.';

-- One row per hour from the prompt opening (to the hour) to it closing, with
-- each person's first open (the earlier of their open and their answer) and
-- each answer counted in its hour. Nothing for an unknown prompt.
create function public.admin_mix_timeline(p_prompt_id uuid)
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
        where prompts.id = p_prompt_id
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

comment on function public.admin_mix_timeline(uuid) is
  'Admins only: a Midweek Mix prompt''s first opens and answers per hour, from opening to close.';

revoke all on function public.admin_mix_prompts() from public, anon;
revoke all on function public.admin_mix_timeline(uuid) from public, anon;
grant execute on function public.admin_mix_prompts() to authenticated;
grant execute on function public.admin_mix_timeline(uuid) to authenticated;

-- --- admin_users gains mix_answers and mix_listens --------------------------------------

-- Its columns change, so it's dropped and made again (with its grants).
drop function public.admin_users();

create function public.admin_users()
returns table (
  user_id uuid,
  display_name text,
  sign_up_method text,
  created_at timestamptz,
  last_seen_at timestamptz,
  activity_score numeric,
  visits_7d integer,
  visits_30d integer,
  friends integer,
  groups integer,
  picks integer,
  likes integer,
  comments integer,
  playbacks integer,
  spotify_opens integer,
  mix_answers integer,
  mix_listens integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  today date := (now() at time zone 'Australia/Brisbane')::date;
begin
  perform private.require_admin();
  return query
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
           (select coalesce(sum(played.plays), 0) from public.playback_days as played
             where played.user_id = profiles.id)::integer,
           (select coalesce(sum(opened.opens), 0) from public.spotify_open_days as opened
             where opened.user_id = profiles.id)::integer,
           (select count(*) from public.mix_answers as answered where answered.user_id = profiles.id)::integer,
           (select count(*) from public.mix_listens as heard where heard.user_id = profiles.id)::integer
      from public.profiles
      left join auth.users on users.id = profiles.id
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

comment on function public.admin_users() is
  'Admins only: one row per account with sign-up method, dates, activity score and counts (playbacks, Spotify opens, Midweek Mix answers and previews heard included). Never email addresses or songs.';

revoke all on function public.admin_users() from public, anon;
grant execute on function public.admin_users() to authenticated;

-- Let the Data API see the new tables and functions straight away.
notify pgrst, 'reload schema';
