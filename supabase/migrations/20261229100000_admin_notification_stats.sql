-- The admin centre's Notifications page: how many people have notifications,
-- and what everyone else answered. Totals only, never who.
--
-- Every account with a confirmed name is counted once:
--   confirmed  has at least one registered device, whatever they answered;
--   otherwise, by profiles.preferences' notificationsAnswer:
--   later      "Maybe later";
--   declined   "Don't ask me again", or turned off in Settings;
--   no_answer  anything else, the answers from before everyone was asked
--              again (notificationsSetup, notificationsPill) included.
-- lost is the people who answered "on" but have no registered device any more
-- (they're part of no_answer too). The devices_ counts are per device, by
-- whose service it's at, and the off_ counts are confirmed people who have
-- turned that kind off in Settings (no settings row means all on).
create function public.admin_notification_stats()
returns table (
  people integer,
  confirmed integer,
  later integer,
  declined integer,
  no_answer integer,
  lost integer,
  devices_apple integer,
  devices_google integer,
  devices_other integer,
  off_reminder integer,
  off_reveal integer,
  off_friend_request integer,
  off_request_accepted integer,
  off_comment integer,
  off_mix integer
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

comment on function public.admin_notification_stats() is
  'Admins only: how many people have notifications on, what the rest answered, their devices by service, and the kinds switched off. Totals only, never who.';
revoke all on function public.admin_notification_stats() from public, anon;
grant execute on function public.admin_notification_stats() to authenticated;
