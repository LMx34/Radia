-- Account preferences: a JSON object on each profile, {} to start with, that
-- only its owner can read or change. The first use is the first-run setup's
-- notifications step: { "notificationsSetup": "done" | "declined" } stops it
-- asking, on every device. The app treats any missing or unexpected value as
-- "not decided" (src/features/first-run/preferences.ts), so new keys can be
-- added without another migration.
--
-- Friends and group-mates can read the rest of a profile, so this column is
-- hidden from everyone with column grants: `authenticated` may select every
-- profile column except `preferences`. The owner reads and changes theirs only
-- through my_preferences() and set_my_preference(key, value), which act on
-- the caller's own row and nothing else.

alter table public.profiles
  add column preferences jsonb not null default '{}'::jsonb,
  add constraint profiles_preferences_object check (jsonb_typeof(preferences) = 'object'),
  add constraint profiles_preferences_size check (octet_length(preferences::text) <= 4096);

comment on column public.profiles.preferences is
  'The owner''s preferences, as a JSON object (at most 4096 bytes). Readable and changeable only by the owner, through my_preferences() and set_my_preference().';

-- Everyone keeps every other column, as before (the row rules are unchanged).
revoke select on table public.profiles from authenticated;
grant select (id, display_name, avatar_url, created_at) on table public.profiles to authenticated;

-- The caller's own preferences ({} if they have none).
create function public.my_preferences()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select profiles.preferences from public.profiles where profiles.id = (select auth.uid())),
    '{}'::jsonb
  );
$$;

comment on function public.my_preferences() is
  'The caller''s own preferences ({} if none). Nothing about anyone else.';

-- Sets one key of the caller's own preferences, keeping the rest, and returns
-- the new preferences. Refuses an empty key, a key over 64 characters, and a
-- change that would make the preferences larger than 4096 bytes.
create function public.set_my_preference(key text, value jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  updated jsonb;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if key is null or char_length(key) < 1 or char_length(key) > 64 then
    raise exception 'A preference''s name must be 1 to 64 characters' using errcode = '22023';
  end if;

  select profiles.preferences || jsonb_build_object(key, coalesce(value, 'null'::jsonb))
    into updated
    from public.profiles
    where profiles.id = me;
  if updated is null then
    raise exception 'No profile' using errcode = 'P0002';
  end if;
  if octet_length(updated::text) > 4096 then
    raise exception 'Preferences can be at most 4096 bytes' using errcode = '22023';
  end if;

  update public.profiles set preferences = updated where profiles.id = me;
  return updated;
end;
$$;

comment on function public.set_my_preference(text, jsonb) is
  'Sets one key of the caller''s own preferences, keeping the rest, and returns them. Key: 1 to 64 characters. Preferences: at most 4096 bytes.';

revoke execute on function public.my_preferences() from public, anon;
grant execute on function public.my_preferences() to authenticated;
revoke execute on function public.set_my_preference(text, jsonb) from public, anon;
grant execute on function public.set_my_preference(text, jsonb) to authenticated;
