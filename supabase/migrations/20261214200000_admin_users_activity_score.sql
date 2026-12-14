-- The admin centre's Users table shows each person's activity score.
--
-- - admin_users gains an activity_score column: profiles.activity_score
--   (0-100, recomputed daily by refresh_activity_scores()), for admins only.
--   The column itself stays unreadable through the Data API, so nobody else
--   sees anyone's score, their own included.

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
  spotify_opens integer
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
             where opened.user_id = profiles.id)::integer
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
  'Admins only: one row per account with sign-up method, dates, activity score and counts (playbacks and Spotify opens included). Never email addresses or songs.';

revoke all on function public.admin_users() from public, anon;
grant execute on function public.admin_users() to authenticated;
