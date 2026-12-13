-- One-off announcements: an app update sent once to every device with
-- notifications on, whatever its switches say (the first was the Midweek
-- Mix's launch, 15 December 2026). One row per announcement that has gone
-- out, or is going out.
--
-- The app writes the row *before* sending (sendAnnouncement in
-- src/features/notifications/server.ts). A second call, a retry or two calls
-- at once find it and send nothing, so an announcement goes out at most once.
-- If sending can't start at all (the keys or the devices couldn't be read),
-- the app removes the row again so a later call can try.
--
-- Like sent_notifications, it has no rules at all, so only the app's server
-- (the secret key) can read or write it.

create table public.sent_announcements (
  announcement text primary key
    constraint sent_announcements_name check (announcement ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  sent_at timestamptz not null default now(),
  devices integer
    constraint sent_announcements_devices check (devices >= 0)
);

comment on table public.sent_announcements is
  'One-off announcements already sent (or being sent), one row each. Written before sending, so each goes out at most once.';
comment on column public.sent_announcements.devices is
  'How many devices it reached, filled in once sending finished. Empty while it''s being sent, or if sending stopped part way.';

alter table public.sent_announcements enable row level security;

revoke all on table public.sent_announcements from anon, authenticated;
grant all on table public.sent_announcements to service_role;
