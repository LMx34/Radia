-- The admin centre's "Answers by day" gains Friday, now that the Midweek Mix
-- closes on Friday: answers_day_4 is Friday, and answers_day_3 is Thursday
-- alone (it was Thursday and anything later). Nothing else changes.
--
-- Its columns change, so it's dropped and made again (with its grants).
drop function public.admin_mix_prompts();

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
      where prompts.opens_at <= now()
      order by prompts.opens_at, prompts.id;
end;
$$;

comment on function public.admin_mix_prompts() is
  'Admins only: one row per opened Midweek Mix prompt with its counts and rates. Never songs, captions, comment text or who did what.';

revoke all on function public.admin_mix_prompts() from public, anon;
grant execute on function public.admin_mix_prompts() to authenticated;

notify pgrst, 'reload schema';
