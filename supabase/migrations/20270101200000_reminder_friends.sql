-- The weekly pick reminders name friends who've picked (Ben, 1 January 2027):
-- "7 of your friends have, including Sam, Mia and Jo", closest first.
--
-- For each person being reminded: how many of their friends have picked for
-- the upcoming reveal, and the names of the three closest of those. This is a
-- third place that gives out "locked in" (after group_lock_ins and
-- friend_lock_ins). Each person is told only about their own friends, as on
-- People and Home, and only the app's server may ask.
--
-- How close a friend is, from both people's posts and Midweek Mix answers:
--
--                                  you, on theirs   them, on yours
--   a comment or reply                   3               1.5
--     (the newest 3 on each post or answer)
--   a like                               2               1
--   a listen (the first)                 1               never counted, as
--                                                        nobody is told who
--                                                        listened to them
--
-- The last 28 days count in full, the 28 before that count half, and older
-- than that nothing. Ties go to more shared groups, then the newer
-- friendship (not the older, as everyone's first friend is the owner), then
-- the lower user ID.
--
--   p_reveal_at  the upcoming reveal (nothing comes back for a past one)
--   p_people     who's being reminded
--
-- One row per person with at least one friend: nobody has picked when
-- friends_picked is 0, and names is then empty.

create function public.reminder_friends(p_reveal_at timestamptz, p_people uuid[])
returns table (user_id uuid, friends_picked integer, names text[])
language sql
stable
security definer
set search_path = ''
as $$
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

comment on function public.reminder_friends(timestamptz, uuid[]) is
  'For the pick reminders: how many of each person''s friends have picked for the given upcoming reveal, and the names of the three closest who have. Never the song, a score, or who did what. Secret key only.';

revoke all on function public.reminder_friends(timestamptz, uuid[]) from public, anon, authenticated;
grant execute on function public.reminder_friends(timestamptz, uuid[]) to service_role;

-- Let the Data API see it straight away.
notify pgrst, 'reload schema';
