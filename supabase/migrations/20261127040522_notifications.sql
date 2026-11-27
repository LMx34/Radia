-- Radia, Stage 6: notifications.
--
-- People turn notifications on for each phone or computer they use
-- (Settings, Notifications). For each device, the browser gives an address
-- at its notification service (Apple's, Google's, Mozilla's or Microsoft's)
-- and keys for encrypting messages to it: a "push subscription", kept here.
-- The app's server sends four kinds of notification, and everyone has a
-- switch for each:
--   reminder          3 hours before the reveal, if you haven't picked yet
--   reveal            at the reveal
--   friend_request    when someone sends you a friend request
--   request_accepted  when someone accepts yours
--
-- The weekly ones are started by a timer here in the database (Supabase
-- Cron): every 15 minutes it asks the app whether anything is due. The app
-- decides, using the reveal time in src/config.ts, so that stays the one
-- place to change it. sent_notifications makes sure each weekly
-- notification goes out only once.
--
-- The keys for signing notifications, and the password the timer uses when
-- it calls the app, are kept (encrypted) in this project's Vault. A script
-- puts them there (scripts/setup-notifications.mjs); they're never in the
-- code. Only the app's server can read them.


-- ===========================================================================
-- Building blocks
-- ===========================================================================

-- The timer, and the way it calls the app.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;


-- ===========================================================================
-- Tables
-- ===========================================================================

-- Devices with notifications on. The endpoint is the device's address at
-- its notification service; p256dh and auth are its encryption keys.
create table public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  constraint push_subscriptions_sizes check (
    char_length(endpoint) <= 2000 and char_length(p256dh) <= 200 and char_length(auth) <= 100
  )
);

comment on table public.push_subscriptions is
  'Devices with notifications turned on: one row per phone or computer.';

-- Finding someone's devices.
create index push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

-- Everyone's switches. No row means everything is on.
create table public.notification_settings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  reminder boolean not null default true,
  reveal boolean not null default true,
  friend_request boolean not null default true,
  request_accepted boolean not null default true,
  updated_at timestamptz not null default now()
);

comment on table public.notification_settings is
  'Which notifications each person wants. No row means all of them.';

create trigger notification_settings_set_updated_at
  before update on public.notification_settings
  for each row execute function public.set_updated_at();

-- The weekly notifications already sent, so each goes out once. reveal_at
-- is the reveal it's about.
create table public.sent_notifications (
  kind text not null constraint sent_notifications_kind check (kind in ('reminder', 'reveal')),
  reveal_at timestamptz not null,
  sent_at timestamptz not null default now(),
  primary key (kind, reveal_at)
);

comment on table public.sent_notifications is
  'The weekly notifications (Sunday reminder, reveal) already sent.';


-- ===========================================================================
-- Who can see what
-- ===========================================================================

alter table public.push_subscriptions enable row level security;
alter table public.notification_settings enable row level security;
-- sent_notifications has no rules at all, so only the app's server can use it.
alter table public.sent_notifications enable row level security;

create policy "See your own devices"
  on public.push_subscriptions for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "See your own notification settings"
  on public.notification_settings for select
  to authenticated
  using (user_id = (select auth.uid()));

-- People can only read their own rows. Changes go through the functions
-- below.
revoke all on table
  public.push_subscriptions, public.notification_settings, public.sent_notifications
  from anon, authenticated;
grant select on table public.push_subscriptions, public.notification_settings to authenticated;
grant all on table
  public.push_subscriptions, public.notification_settings, public.sent_notifications
  to service_role;


-- ===========================================================================
-- What people can do (the app calls these as the signed-in person)
-- ===========================================================================

-- Turns notifications on for a device: stores its push subscription as
-- yours. If the device was someone else's before (say two of you share a
-- phone), it's yours now. Only the real notification services are accepted,
-- so the app never sends anything anywhere else.
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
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
$$;

-- Turns notifications off for one of your devices.
create function public.remove_push_subscription(p_endpoint text)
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
  delete from public.push_subscriptions
  where push_subscriptions.endpoint = p_endpoint and push_subscriptions.user_id = me;
end;
$$;

-- Flips one of your switches: p_kind is 'reminder', 'reveal',
-- 'friend_request' or 'request_accepted'.
create function public.set_notification_setting(p_kind text, p_on boolean)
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
  if p_kind is null or p_kind not in ('reminder', 'reveal', 'friend_request', 'request_accepted')
    or p_on is null then
    raise exception 'There''s no such notification switch.' using errcode = '22023';
  end if;

  insert into public.notification_settings (user_id) values (me) on conflict (user_id) do nothing;
  update public.notification_settings
  set reminder = case when p_kind = 'reminder' then p_on else reminder end,
      reveal = case when p_kind = 'reveal' then p_on else reveal end,
      friend_request = case when p_kind = 'friend_request' then p_on else friend_request end,
      request_accepted = case when p_kind = 'request_accepted' then p_on else request_accepted end
  where notification_settings.user_id = me;
end;
$$;

revoke all on function public.save_push_subscription(text, text, text) from public, anon;
revoke all on function public.remove_push_subscription(text) from public, anon;
revoke all on function public.set_notification_setting(text, boolean) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
grant execute on function public.remove_push_subscription(text) to authenticated;
grant execute on function public.set_notification_setting(text, boolean) to authenticated;


-- ===========================================================================
-- The keys (only the app's server)
-- ===========================================================================

-- The keys for signing notifications, and the timer's password, from Vault.
create function public.notification_keys()
returns table (vapid_public_key text, vapid_private_key text, cron_secret text)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select decrypted_secret from vault.decrypted_secrets where name = 'radia_vapid_public_key'),
    (select decrypted_secret from vault.decrypted_secrets where name = 'radia_vapid_private_key'),
    (select decrypted_secret from vault.decrypted_secrets where name = 'radia_cron_secret')
$$;

-- Used by scripts/setup-notifications.mjs. Stores the keys and the timer's
-- password, only if there aren't any yet (replacing the keys would stop
-- every device's notifications). On the live project it also stores the
-- app's address, which turns the timer's calls on. Says what it did.
create function public.setup_notifications(
  p_vapid_public_key text,
  p_vapid_private_key text,
  p_cron_secret text,
  p_site_url text
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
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
$$;

revoke all on function public.notification_keys() from public, anon, authenticated;
revoke all on function public.setup_notifications(text, text, text, text) from public, anon, authenticated;
grant execute on function public.notification_keys() to service_role;
grant execute on function public.setup_notifications(text, text, text, text) to service_role;


-- ===========================================================================
-- The timer
-- ===========================================================================

-- Asks the app to send any weekly notifications that are due. It only does
-- anything once this project knows the app's address (the live one does;
-- the test one doesn't, so its timer just ticks).
create function private.check_notifications()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  site_url text;
  secret text;
begin
  select decrypted_secret into site_url from vault.decrypted_secrets where name = 'radia_site_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'radia_cron_secret';
  if site_url is null or secret is null then
    return;
  end if;
  perform net.http_post(
    url := site_url || '/api/notifications/scheduled',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;

revoke all on function private.check_notifications() from public;

-- Every 15 minutes, all day: the app works out whether anything is due.
select cron.schedule('radia-notifications', '*/15 * * * *', 'select private.check_notifications()');


-- Let the Data API see the new tables and functions straight away.
notify pgrst, 'reload schema';
