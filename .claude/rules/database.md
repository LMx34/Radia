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
- **Midweek Mix** (`mix_prompts`, `mix_answers`, `mix_comments`, `mix_views`; the plan is `docs/specs/midweek-mix.md`).
  - **Nothing is ever deleted.** Signed-in people can't delete anything, their own comments included, and a prompt with answers can't be deleted even with the secret key.
  - **Prompts** are added by hand in the Table Editor: only `opens_on` (a Tuesday) and `prompt`. A trigger fills in `opens_at` (Tuesday 00:00:00) and `closes_at` (Thursday 23:59:59), Brisbane time, and works them out again if the date is corrected. They can be null only in the generated types, never in the table. Nobody signed in can read a prompt before `opens_at`, so the current mix is the readable prompt with the latest `opens_at`.
  - **Answers** have the same song columns and limits as `picks`, so a new song column on one needs adding to both. There's one per person per prompt, added only while it's open.
  - **Answer to see.** You read a connection's answer if its prompt has closed, or if you've answered that prompt too (`private.my_mix_prompt_ids()`).
  - **The song is final.** Column grants let people change only `caption` (at any time), and a trigger stops even the secret key changing `spotify_track_id`, `prompt_id` or `user_id`.
  - **`mix_answerers(p_prompt_id)`** says which of the caller's connections have answered, before the caller has: ID, name and photo only, never the song, caption or time. Don't loosen the rules on `mix_answers` for this.
  - **Comments** follow the answer's rule, plus being connected to the commenter. **Views** are readable only by the viewer.
  - `mix_views` also links answers and profiles. As with `likes`, embeds must name the foreign key (`profiles!mix_answers_user_id_fkey`), or Supabase refuses the request as ambiguous.
  - Inserts may name only the columns people fill in. `created_at`, `updated_at` and `viewed_at` are refused.
  - `npm run mix:test-prompt` adds a prompt to the test project that's open for a few minutes. It has no `--live`.
  - **Metrics** (the admin centre's `/admin/mix`, from `POST /api/mix-events`): `mix_opens` (first open per person per prompt, only while it's taking answers, by `record_mix_open`), `mix_listens` (first preview heard per person per answer, never your own, only answers you may read, by `record_mix_listen`) and `mix_spotify_open_days` (Spotify taps per person, prompt and Brisbane date, at most 200, by `record_mix_spotify_open`). Nobody reads or writes them through the API. `app_settings.mix_tracking_started_at` is when they began, so earlier prompts show "–". `admin_mix_prompts()` and `admin_mix_timeline(p_prompt_id)` give admins counts only; "opened" counts anyone with an open or an answer.
- **`profiles`.**
  - `preferences` is the owner's settings as a JSON object (`{}` by default, at most 4 KB). Only the owner reads or changes it, through `my_preferences()` and `set_my_preference(key, value)` (one key at a time, keeping the rest). The app reads it through `readPreferences` (`src/features/first-run/preferences.ts`), where a missing or unexpected value means "not decided".
  - **Names are unique** among confirmed profiles, ignoring case (`profiles_display_name_unique` on `lower(display_name) where name_confirmed`); a clash is 23505.
  - **`name_confirmed`** is false for a new Google account until `confirm_my_name(p_name)` (which also befriends the owner, while the switch is on). Readable, never updatable through the Data API. Every profile starts unconfirmed, and the deferred `profiles_settle_new` trigger confirms it at the end of the creating transaction unless all its logins are Google (accounts made with the secret key get their app_metadata in a later update). Marking a login `name_confirmed` confirms its profile too, or takes the mark off again if the name is taken. Triggers refuse (42501) friend requests, friendships and group memberships for unconfirmed people.
  - `display_name_taken(p_name)` (secret key only) is sign-up's check. `password_reset_allowed(p_email)` (secret key only) is the password reset's: true only for an email login not marked `google_linked`, ignoring case. `purge_unconfirmed_accounts(p_older_than)` (secret key and hourly Cron) deletes Google-only accounts still unconfirmed after 24 hours; never one whose login is marked confirmed.
  - It's hidden with column grants, so **never select every column of `profiles`**: `select("*")`, `profiles(*)` or `.update(…).select()` with no columns is refused for everyone, the owner included. Name the columns (`id, display_name, avatar_url, created_at`).
  - **`activity_score`** (0–100) and `activity_score_updated_at` are recomputed daily at 03:00 Brisbane by `refresh_activity_scores()` (secret key and Cron only) from the last 28 days: revealed picks, comments, likes, preview plays, visits and last seen. Nobody reads or changes them through the Data API, their own included; only `friend_suggestions` (for ranking) and the admin-only `admin_users` (the Users table's "Activity score" column) use the score.
- **Friend suggestions.** `friend_suggestions(max_count)` (1–10, default 5) ranks confirmed people who aren't the caller's friends, with no pending request either way and not dismissed, by `20 × mutual friends + activity_score`. People with no mutual friends need a score above 0. It returns only `user_id`, `display_name`, `avatar_url` and `mutual_count`: never the score or who the mutual friends are. `dismiss_friend_suggestion(target)` hides someone for good; `friend_suggestion_dismissals` is readable only by the person who dismissed.
- **Friends via suggestions.** `request_friend_from_suggestion(p_person_id)` ("Add friend" on a suggestion) is exactly `send_friend_request`, and also writes a row to `suggestion_friend_requests` (one per asker and person asked, the first time: `requested_at`, and `accepted_at` set by a deferred trigger on `friend_requests` when the two are friends by the end of the transaction that removed the waiting request). Nobody reads or writes the table through the API; `admin_daily_suggestion_friends(p_from, p_to)` and `admin_suggestion_friend_totals()` give admins counts only.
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
- **`sent_announcements`.** One-off announcements already sent or being sent (`announcement`, `sent_at`, `devices`), written before sending so each goes out at most once. No rules at all: only the secret key reads or writes it (see "Announcements" in `.claude/rules/notifications.md`).
- **`admins`.** The accounts that may open the admin centre. Managed only with the secret key (the Table Editor), like `app_settings`. `is_admin()` answers for the caller (false when logged out).
- **`activity_days`.** One row per person per Brisbane date: `visits` and `last_seen_at`. Written only by `record_visit()` (from `POST /api/activity`): less than 30 minutes since last seen continues a visit, otherwise it's a new one, and activity past midnight makes the new day's row with 0 visits. The admin centre's pages never send it, so time spent only there isn't a visit. Kept for good.
- **`timings`.** How long searches, previews and page loads took (`kind`, `ms`, `ok`, `detail`; the thirteen kinds are in `src/features/analytics/timings.ts`, and listed again in the `timings.kind` check, `record_timings()` and `private.require_timing_kind()`: change all four together). `song-search-server` and `song-lookup-server` (saving a pick or Midweek Mix answer) carry a detail naming whose Spotify keys were used, `user` or `app`, and on failure why: `user-expired`, `user-quota`, `app-rate-limited`, `app-error` and so on. `spotify-suggestions-server` and `spotify-playlists-server` (the song search's suggestions and playlists, always the person's own Spotify) carry `user`, or the failure's reason alone (`quota`, `expired`…). Older ones have no detail, which counts as `app` (`admin_timing_breakdown` groups them with `app` for those two kinds, so each source's percentiles cover old and new timings together). Written only by `record_timings(p_events)` (1 to 20 events, all or nothing, always for the caller). `purge_old_timings()` (secret key and Cron only) deletes them after 90 days, nightly.
- **`post_counts(pick_ids)`** gives a profile grid's numbers: for each revealed pick the caller may see (at most 200 IDs), its total likes, comments and listeners (not the poster). The totals are everyone's, including people the caller isn't connected to, but only as numbers, never who. `security definer`; never answers for an upcoming pick.
- **The admin centre's functions** (`admin_daily_activity`, `admin_user_totals`, `admin_pick_rate`, `admin_users`, `admin_timing_summary`, `admin_timing_daily`, `admin_timing_breakdown`, `admin_mix_prompts`, `admin_mix_timeline`, `admin_spotify_lookups`, `admin_spotify_connections`, `admin_song_choices`, `admin_spotify_play_syncs`, `admin_spotify_week_saves`) are `security definer` and refuse (42501) anyone who isn't an admin, through `private.require_admin()`. They return names, sign-up methods, dates, counts and timing percentiles only: never email addresses, songs, captions, comment text, or whether a particular person has picked for the upcoming reveal. Percentiles are continuous and rounded half up. `admin_daily_activity(null, p_to)` goes back at most 999 days, so it fits the Data API's 1 000-row answers. `record_timings` refuses (54000) a batch that would take the caller past 200 timings in the last hour.
- Nobody reads `admins`, `activity_days` or `timings` through the API, their own rows included: only the admin centre's admin-only functions do. New tables need `grant all … to service_role` (the test project doesn't grant it by default).
- **Auth hook.** `before_user_created(event)` is Supabase's "before user created" hook: it allows Google accounts and accounts marked `created_by: radia-server`, and refuses the rest with a 403. Only `supabase_auth_admin` and `service_role` may run it. Supabase doesn't run the hook for accounts made with the secret key (server sign-up, scripts), so the mark is a label rather than what lets them through. `handle_new_user` names a new profile from `display_name`, then Google's `full_name`, then `name`.
- **`spotify_connections`** (connecting your own Spotify account, behind `SPOTIFY_OAUTH_ENABLED`; see "Connecting Spotify" in `.claude/rules/home-and-picker.md`).
  - One row per account (`user_id`, cascade on delete) with the Spotify user (`spotify_user_id`, unique: one Spotify account belongs to at most one Radia account), its name, the granted `scopes` (text[]), both tokens **encrypted by the app** (AES-256-GCM under `SPOTIFY_TOKEN_KEY`, which the database never sees), `access_expires_at` and `authorised_at`. Spotify's refresh tokens expire 6 months after `authorised_at`, and refreshing doesn't extend it.
  - Row-level security with no policies, and no grants for `anon` or `authenticated`: only the secret key (the server) reads or writes it, the owner included.
  - `profiles.spotify_connected_at` is kept in step by a trigger (set on insert, cleared on delete) and `profiles.spotify_prompt_dismissed_at` is Home's "Don't ask again". Neither column is readable or writable by anyone signed in, the owner included.
  - `my_spotify_status()` gives the caller their own `connected`, `spotify_display_name` and `prompt_dismissed` (never tokens), and `dismiss_my_spotify_prompt()` sets their "Don't ask again" (keeping the first time). Both refuse a logged-out caller (42501).
  - **Saved plays** (`spotify_plays`, the song search's "most played"): one row per person and `played_at` (the key), with `spotify_track_id` and the song's summary (`track`, at most 2 KB). Written hourly by the app (`POST /api/spotify/plays`, asked by Cron's `private.save_spotify_plays()` with the notifications timer's Vault password and site address; without them it does nothing, as locally). `purge_old_spotify_plays()` (secret key and daily Cron) deletes plays older than 7 days and job runs older than 90. A trigger deletes someone's plays when their connection is deleted. Server-only: no grants for `anon` or `authenticated`.
  - **Job runs** (`spotify_play_syncs`): one row per run (`ran_at`, `people`, `plays_saved`, and failures `expired`, `quota`, `rate_limited`, `errors`). Server-only.
  - **Where songs were chosen** (`song_choices`): one row per pick (`pick_id`) or Midweek Mix answer (`mix_answer_id`), exactly one set, each unique and cascading, with `user_id`, `source` (`search`, `suggestion`, `playlist`), `chosen_on` (Brisbane date) and `chosen_at`. Written by the save actions after the answer, with the secret key; a caption-only re-save keeps it. Never on `picks` or `mix_answers` (friends read those, and it would show who has connected). Server-only.
  - **Saved weeks** (saving the latest revealed week as a private Spotify playlist): `spotify_week_playlists` remembered each person's playlist per week (`reveal_at`) and target (`group_id`, null for the Feed; unique with nulls not distinct), so saving again updated it. Since "Turn into a playlist" (18 December 2026) makes a new playlist each time, nothing reads or writes it; a later migration can drop it. It goes with the account, the group, or the person's Spotify connection (a trigger). `spotify_week_saves` logs each successful save (`target` `feed` or `group`, `created`, `saved_at`; `group_id` set to null when the group goes). Both server-only. `admin_spotify_week_saves(p_since)` (admin-only, counts only) gives per week the playlists made and updated from the Feed and groups, how many people saved, and `connected`, the most connections one run of the play-saving job checked that week (null with no runs), for the completion rate.
  - **Admin figures.** `admin_spotify_connections()` is how many accounts are connected (a total, never who: the one exception to "nobody but the server"). `admin_spotify_lookups(p_since)` counts `song-search-server`, `song-lookup-server`, `spotify-suggestions-server`, `spotify-playlists-server` and `spotify-save-week-server` timings per Brisbane date, action (`search`, `save`, `suggestions`, `playlists` or `save-week`), source (`user` or `app`; the last three are always `user`) and outcome (`ok` or the failure's reason; an unknown failed detail is `error`). `admin_song_choices(p_since)` counts picks and answers per Brisbane date chosen, kind (`pick` or `mix`) and source; `admin_spotify_play_syncs(p_since)` gives the job per Brisbane date (runs, the busiest run's people, and totals). Both are admin-only (42501) and give counts only.
- **Storage.** Profile photos are in the private `avatars` bucket.
- **Database functions** make changes wherever the rules need it: sign-up connections, friend requests and groups.

## Writing a migration

1. Agree it in the group chat first (one person at a time), and pull `main` before you start.
2. Write it in `supabase/migrations/`.
3. Apply it to the **test** project only (`supabase db push`).
4. Regenerate `src/lib/database.types.ts`, then `supabase/schema.sql` with `npm run db:schema` (needs Docker running and `npx supabase login` once).
5. Run `npm run test:db` (Claude: the test server's `run_checks` with `steps: ["db"]`). Add cases with a stranger, a friend and a group-mate for any new rule.
6. **Never delete or rewrite real people's data.** 

## Rolling out in steps

If code on `main` would break with the new database, release in steps, as was done for likes:

1. first, a code change that works with both the old and the new database;
2. then the migration;
3. then the rest.


