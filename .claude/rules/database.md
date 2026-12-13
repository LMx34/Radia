---
paths:
  - "supabase/**"
  - "src/lib/database.types.ts"
  - "src/lib/supabase/**"
  - "scripts/tests/database/rules.mjs"
  - "src/features/*/actions.ts"
  - "src/app/api/**"
  - "src/features/settings/photo-form.tsx"
---

# Database

The structure is in `supabase/migrations/`, and `src/lib/database.types.ts` is generated from it. Column lists live there; this file records the rules behind them.

## Tables and their rules

- **`picks`.**
  - There's one pick per user per `reveal_at`.
  - `preview_url` is an iTunes preview address, or empty.
  - `music` is the song's details as versioned JSON (an object with `v`, at most 8 KB; version 2 added `explicit`), or empty for picks saved before it existed. The app reads and writes it only through `SongDetails` (`src/lib/music/schema.ts`), which checks each field. It follows the picks rules like any other column.
  - Nobody may read another user's pick before its `reveal_at`, or ever read the pick of someone they aren't connected to.
  - **The one exception, "locked in":** two functions say whether someone has a pick for an upcoming reveal.
    - `group_lock_ins(reveal, only_group)` covers the members of the caller's groups. It returns only `group_id`, `user_id` and `locked_in`, and nothing for groups the caller isn't in.
    - `friend_lock_ins(reveal)` covers the caller's own friends. It returns only `user_id` and `locked_in`, and nothing about anyone else.
    - Both are `security definer`, never return song details, and return nothing for a reveal that has passed.
    - The picks table's own rules stay as they are. Don't loosen them for this.
  - **Streaks** (`pick_streaks(people, latest, step)`) run with the caller's own rights (`security invoker`), so they count only picks the caller can see, and never a pick for a reveal still to come.
- **`comments`.** You see comments from people you're connected to, on picks you can see.
- **`likes`.**
  - There's one like per person per pick, and never on your own pick.
  - You see likes from your connections on picks you can see, and every like on your own picks.
  - If someone who liked your pick later unfriends you, their like stays but shows as "Someone".
  - `likes` also links picks and profiles. Embeds must name the foreign key (`profiles!picks_user_id_fkey`), or Supabase refuses the request as ambiguous.
- **`profiles`.**
  - `preferences` is the owner's settings as a JSON object (`{}` by default, at most 4 KB). Only the owner reads or changes it, through `my_preferences()` and `set_my_preference(key, value)` (one key at a time, keeping the rest). The app reads it through `readPreferences` (`src/features/first-run/preferences.ts`), where a missing or unexpected value means "not decided".
  - It's hidden with column grants, so **never select every column of `profiles`**: `select("*")`, `profiles(*)` or `.update(…).select()` with no columns is refused for everyone, the owner included. Name the columns (`id, display_name, avatar_url, created_at`).
- **`personal_codes`.** Each code is readable only by its owner.
- **`friendships`.** Always mutual, stored once each way.
- **`groups` and `group_members`.**
  - If the creator leaves, the longest-standing member takes over.
  - When the last member leaves, the group is deleted.
- **`friend_requests`.**
  - There's at most one per pair.
  - A request is removed once it's accepted, declined or cancelled, or once the two people become friends some other way.
- **`app_settings`.** One row: `owner_id` and the `auto_friend_owner` switch. Account owners edit it in Supabase's Table Editor.
- **`push_subscriptions`.** One row per device. Only the real notification services (Apple's, Google's, Mozilla's and Microsoft's) are accepted.
- **`notification_settings`.** One row per user. No row means everything is on.
- **`sent_notifications`.** The weekly notifications already sent (`kind`, `reveal_at`), so each goes out once.
- **`admins`.** The accounts that may open the admin centre. Managed only with the secret key (the Table Editor), like `app_settings`. `is_admin()` answers for the caller (false when logged out).
- **`activity_days`.** One row per person per Brisbane date: `visits` and `last_seen_at`. Written only by `record_visit()` (from `POST /api/activity`): less than 30 minutes since last seen continues a visit, otherwise it's a new one, and activity past midnight makes the new day's row with 0 visits. The admin centre's pages never send it, so time spent only there isn't a visit. Kept for good.
- **`timings`.** How long searches, previews and page loads took (`kind`, `ms`, `ok`, `detail`; the kinds are in `src/features/analytics/timings.ts`). Written only by `record_timings(p_events)` (1 to 20 events, all or nothing, always for the caller). `purge_old_timings()` (secret key and Cron only) deletes them after 90 days, nightly.
- **`post_counts(pick_ids)`** gives a profile grid's numbers: for each revealed pick the caller may see (at most 200 IDs), its total likes, comments and listeners (not the poster). The totals are everyone's, including people the caller isn't connected to, but only as numbers, never who. `security definer`; never answers for an upcoming pick.
- **The admin centre's functions** (`admin_daily_activity`, `admin_user_totals`, `admin_pick_rate`, `admin_users`, `admin_timing_summary`, `admin_timing_daily`, `admin_timing_breakdown`) are `security definer` and refuse (42501) anyone who isn't an admin, through `private.require_admin()`. They return names, sign-up methods, dates, counts and timing percentiles only: never email addresses, songs, captions, comment text, or whether a particular person has picked for the upcoming reveal. Percentiles are continuous and rounded half up. `admin_daily_activity(null, p_to)` goes back at most 999 days, so it fits the Data API's 1 000-row answers. `record_timings` refuses (54000) a batch that would take the caller past 200 timings in the last hour.
- Nobody reads `admins`, `activity_days` or `timings` through the API, their own rows included: only the admin centre's admin-only functions do. New tables need `grant all … to service_role` (the test project doesn't grant it by default).
- **Auth hook.** `before_user_created(event)` is Supabase's "before user created" hook: it allows Google accounts and accounts marked `created_by: radia-server`, and refuses the rest with a 403. Only `supabase_auth_admin` and `service_role` may run it. Supabase doesn't run the hook for accounts made with the secret key (server sign-up, scripts), so the mark is a label rather than what lets them through. `handle_new_user` names a new profile from `display_name`, then Google's `full_name`, then `name`.
- **Storage.** Profile photos are in the private `avatars` bucket.
- **Database functions** make changes wherever the rules need it: sign-up connections, friend requests and groups.

## Writing a migration

1. Agree it in the group chat first (one person at a time), and pull `main` before you start.
2. Write it in `supabase/migrations/`.
3. Apply it to the **test** project only (`supabase db push`).
4. Regenerate `src/lib/database.types.ts`, then `supabase/schema.sql` with `npm run db:schema` (needs Docker running and `npx supabase login` once).
5. Run `npm run test:db`. Add cases with a stranger, a friend and a group-mate for any new rule.
6. **Never delete or rewrite real people's data.** 

## Rolling out in steps

If code on `main` would break with the new database, release in steps, as was done for likes:

1. first, a code change that works with both the old and the new database;
2. then the migration;
3. then the rest.


