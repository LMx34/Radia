-- Friend suggestions ("People you might know", on People and the Feed).
--
-- Each profile carries an activity score (0-100), recomputed once a day by
-- Cron from the last 28 days of picks, comments, likes, preview plays, visits
-- and when the person was last seen. Suggestions rank people who aren't the
-- caller's friends by 20 x mutual friends + that stored score. Nobody reads a
-- score through the API, their own included: only these functions use it.


-- ---------------------------------------------------------------------------
-- The stored score
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column activity_score numeric(4, 1) not null default 0
    constraint profiles_activity_score_range check (activity_score between 0 and 100),
  add column activity_score_updated_at timestamptz;

comment on column public.profiles.activity_score is
  'How active the person was over the 28 days before the last refresh (0-100). Written only by refresh_activity_scores() (daily Cron); never readable through the Data API, only used inside friend_suggestions().';
comment on column public.profiles.activity_score_updated_at is
  'When refresh_activity_scores() last set activity_score. Not readable through the Data API.';

-- profiles is hidden with column grants (select on named columns only), so
-- the new columns stay unreadable and unchangeable for anon and authenticated.
-- Said again here so it doesn't depend on that.
revoke select (activity_score, activity_score_updated_at) on table public.profiles from anon, authenticated;
revoke update (activity_score, activity_score_updated_at) on table public.profiles from anon, authenticated;

-- Recomputes every profile's score. Each part is capped:
--   revealed picks (reveal_at in the last 28 days, already past)   5 each, 20
--   comments written                                               2 each, 15
--   likes given                                                    1 each, 15
--   preview plays (the last 28 Brisbane dates)                   0.5 each, 10
--   visits (the last 28 Brisbane dates)                            1 each, 20
--   last seen: 20 within 24 h, 15 within 3 days, 10 within 7 days,
--              5 within 28 days, otherwise 0                               20
-- A pick for the upcoming reveal never counts, so the score can't show
-- whether someone has picked yet.
create function public.refresh_activity_scores()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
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

comment on function public.refresh_activity_scores() is
  'Recomputes every profile''s activity_score from the last 28 days. Secret key and the daily Cron job only.';

revoke all on function public.refresh_activity_scores() from public, anon, authenticated;
grant execute on function public.refresh_activity_scores() to service_role;

-- Daily at 03:00 Brisbane (17:00 UTC; Brisbane has no daylight saving).
select cron.schedule(
  'radia-refresh-activity-scores',
  '0 17 * * *',
  'select public.refresh_activity_scores()'
);

-- Score everyone straight away, rather than waiting for the first run.
select public.refresh_activity_scores();


-- ---------------------------------------------------------------------------
-- Dismissed suggestions
-- ---------------------------------------------------------------------------

create table public.friend_suggestion_dismissals (
  user_id uuid not null references public.profiles (id) on delete cascade,
  dismissed_id uuid not null references public.profiles (id) on delete cascade,
  dismissed_at timestamptz not null default now(),
  primary key (user_id, dismissed_id),
  constraint friend_suggestion_dismissals_not_self check (user_id <> dismissed_id)
);

comment on table public.friend_suggestion_dismissals is
  'People someone has dismissed from their friend suggestions, for good. Readable only by the person who dismissed; written only by dismiss_friend_suggestion().';

-- Deleting an account removes the dismissals of it.
create index friend_suggestion_dismissals_dismissed_id_idx
  on public.friend_suggestion_dismissals (dismissed_id);

alter table public.friend_suggestion_dismissals enable row level security;
revoke all on table public.friend_suggestion_dismissals from anon, authenticated;
grant select on table public.friend_suggestion_dismissals to authenticated;
grant all on table public.friend_suggestion_dismissals to service_role;

create policy "People read their own dismissals"
  on public.friend_suggestion_dismissals for select
  to authenticated
  using (user_id = (select auth.uid()));

-- "×" on a suggestion. Does nothing (and raises nothing) for the caller
-- themselves, an unknown person, or a caller whose name isn't confirmed yet.
create function public.dismiss_friend_suggestion(target uuid)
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

comment on function public.dismiss_friend_suggestion(uuid) is
  'Hides someone from the caller''s friend suggestions for good. Affects only the caller''s own suggestions.';

revoke all on function public.dismiss_friend_suggestion(uuid) from public, anon;
grant execute on function public.dismiss_friend_suggestion(uuid) to authenticated;


-- ---------------------------------------------------------------------------
-- The suggestions
-- ---------------------------------------------------------------------------

-- Up to max_count (clamped to 1-10) people the caller might know, best first:
-- confirmed people who aren't the caller or their friend, with no pending
-- request either way and not dismissed. People with a mutual friend always
-- qualify; people without one only if their stored activity score is above 0.
-- Ranked by 20 x mutual friends + stored score, then more mutual friends,
-- then the higher score, then user id. Gives back only the id, name, photo
-- and how many mutual friends: never the score, who the mutual friends are,
-- or anything about picks.
create function public.friend_suggestions(max_count integer default 5)
returns table (user_id uuid, display_name text, avatar_url text, mutual_count integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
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

comment on function public.friend_suggestions(integer) is
  'People the caller might know, best first: id, name, photo and mutual friend count only. Ranked by 20 x mutual friends + stored activity score.';

revoke all on function public.friend_suggestions(integer) from public, anon;
grant execute on function public.friend_suggestions(integer) to authenticated;


-- Let the Data API see the changes straight away.
notify pgrst, 'reload schema';
