-- Comment notifications (7 December 2026): when someone comments on your
-- song, you get a notification, with a fifth switch in Settings, "Comments
-- on your song". It's on by default: the default fills every existing row,
-- and no row at all still means every kind is on.

alter table public.notification_settings
  add column comment boolean not null default true;

-- Flips one of your switches: p_kind is 'reminder', 'reveal',
-- 'friend_request', 'request_accepted' or 'comment'. (Replaced, so it keeps
-- its grants: logged-in people only.)
create or replace function public.set_notification_setting(p_kind text, p_on boolean)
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
  if p_kind is null or p_kind not in ('reminder', 'reveal', 'friend_request', 'request_accepted', 'comment')
    or p_on is null then
    raise exception 'There''s no such notification switch.' using errcode = '22023';
  end if;

  insert into public.notification_settings (user_id) values (me) on conflict (user_id) do nothing;
  update public.notification_settings
  set reminder = case when p_kind = 'reminder' then p_on else reminder end,
      reveal = case when p_kind = 'reveal' then p_on else reveal end,
      friend_request = case when p_kind = 'friend_request' then p_on else friend_request end,
      request_accepted = case when p_kind = 'request_accepted' then p_on else request_accepted end,
      comment = case when p_kind = 'comment' then p_on else comment end
  where notification_settings.user_id = me;
end;
$$;
