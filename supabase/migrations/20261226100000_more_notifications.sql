-- Three more notifications (Ben, 26 December 2026):
--   - the last call, 24 hours before the reveal, to people who haven't
--     picked (under the existing reminder switch);
--   - "Midweek Mix is out" and "Midweek Mix has closed", quoting the prompt,
--     under a new "Midweek Mix" switch.
-- The new switch is on by default: the default fills every existing row,
-- and no row at all still means every kind is on.

alter table public.notification_settings
  add column mix boolean not null default true;

-- Flips one of your switches: p_kind is 'reminder', 'reveal',
-- 'friend_request', 'request_accepted', 'comment' or 'mix'. (Replaced, so it
-- keeps its grants: logged-in people only.)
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
  if p_kind is null or p_kind not in ('reminder', 'reveal', 'friend_request', 'request_accepted', 'comment', 'mix')
    or p_on is null then
    raise exception 'There''s no such notification switch.' using errcode = '22023';
  end if;

  insert into public.notification_settings (user_id) values (me) on conflict (user_id) do nothing;
  update public.notification_settings
  set reminder = case when p_kind = 'reminder' then p_on else reminder end,
      reveal = case when p_kind = 'reveal' then p_on else reveal end,
      friend_request = case when p_kind = 'friend_request' then p_on else friend_request end,
      request_accepted = case when p_kind = 'request_accepted' then p_on else request_accepted end,
      comment = case when p_kind = 'comment' then p_on else comment end,
      mix = case when p_kind = 'mix' then p_on else mix end
  where notification_settings.user_id = me;
end;
$$;

-- The new kinds in sent_notifications, so each goes out once. For the last
-- call, reveal_at is the reveal it's about, as before. For the Midweek Mix
-- ones it's the prompt's opens_at, which is different for every prompt.
alter table public.sent_notifications
  drop constraint sent_notifications_kind;
alter table public.sent_notifications
  add constraint sent_notifications_kind
  check (kind in ('reminder', 'reveal', 'last_call', 'mix_open', 'mix_closed'));

comment on table public.sent_notifications is
  'The scheduled notifications already sent: the reminder, reveal and last call (reveal_at is the reveal), and the Midweek Mix out and closed (reveal_at is the prompt''s opens_at).';
