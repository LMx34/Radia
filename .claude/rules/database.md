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
  - **The one exception, "locked in":** three functions say whether someone has a pick for an upcoming reveal.
    - `group_lock_ins(reveal, only_group)` covers the members of the caller's groups. It returns only `group_id`, `user_id` and `locked_in`, and nothing for groups the caller isn't in.
    - `friend_lock_ins(reveal)` covers the caller's own friends. It returns only `user_id` and `locked_in`, and nothing about anyone else.
    - `reminder_friends(p_reveal_at, p_people)` (1 January 2027, secret key only) covers each given person's own friends, for the pick reminders. It returns only `user_id`, `friends_picked` and `names` (the three closest who've picked), one row per person with a friend. It never returns a score, or who liked, commented or listened. The scoring is in `notifications.md`.
    - All three are `security definer`, never return song details, and return nothing for a reveal that has passed.
    - The picks table's own rules stay as they are. Don't loosen them for this.
  - **Streaks** (`pick_streaks(people, latest, step)`) run with the caller's own rights (`security invoker`), so they count only picks the caller can see, and never a pick for a reveal still to come.
- **What's on a post** (Lewis, 2 January 2027). If you can see a pick or a Midweek Mix answer, you see every like, comment, reply and golden record on it, whoever made them. Who can see picks, answers and profiles is unchanged, so the people behind them may have profiles you can't read:
  - `people_cards(person_ids)` gives the name, current photo and link to you (`relation`: `friend`, `received`, `sent` or `none`) of confirmed accounts, at most 200 (22023), which name search already gives. Load people with `loadPeople` (`src/features/reactions/load-people.ts`), not by embedding `profiles`, which leaves strangers out.
  - `mutual_friends(p_person_id)` gives your own friends who are also theirs: ID, name and photo.
  - `can_see_posts_of(p_viewer, p_owner)` (secret key only) says whether someone can still see another person's posts. It's asked before telling them about a reply there.
- **`comments`.** You see every comment on picks you can see.
  - **Replies** (20 December 2026): `parent_id` is the original comment a reply answers (null for an original), on the same pick, one level deep, `on delete cascade`. You can write a reply only to an original comment on a pick you can see, checked by `private.can_see_comment_thread(parent, pick)` (`security definer`, because a table's rules can't read the same table). `mix_comments` has the same, with `private.can_see_mix_comment_thread(parent, answer)` and an insert grant on `parent_id`.
  - **GIFs** (21 December 2026): `gif_id`, `gif_title`, `gif_width` and `gif_height` on `comments` and `mix_comments`, the GIPHY ID and size only, never a copy. Either all four are null, or the ID (`^[A-Za-z0-9]{1,64}$`) and both sides (1–4000) are set, with a title of at most 200 characters or none (`*_gif_valid`). `body` may be `''` only when there's a GIF (`*_body_length`, still at most 500). Both refuse with 23514. `mix_comments` grants insert on the four columns. They follow the comment's rules like any other column.
- **`likes`.**
  - There's one like per person per pick, and never on your own pick.
  - You see every like on picks you can see, and your own picks.
  - `likes` also links picks and profiles. Embeds must name the foreign key (`profiles!picks_user_id_fkey`), or Supabase refuses the request as ambiguous.
- **`golden_records`** (1 January 2027). Each person's favourite of a reveal's songs: one row per person per reveal (the primary key), so nobody can have two.
  - You see your own, and every one on picks you can see. `first_given_at` can't be read through the API.
  - Nobody writes to it directly. `give_golden_record(p_pick_id)` gives or moves yours, and `take_back_golden_record(p_pick_id)` takes it back. They refuse (42501) a pick you can't see, one that isn't revealed or your own, and (55000) a week that's over (7 days after its reveal).
  - `golden_record_counts(pick_ids)` gives everyone's totals for revealed picks the caller can see (at most 200 IDs), as numbers only, like `post_counts`.
  - Moving one keeps `first_given_at` (the admin centre's daily figures) and restarts `chosen_at` (the notification's 15 minutes).
  - `golden_record_notifications` records who has been announced on which pick. It outlives taking one back. Only `claim_golden_record_notifications` and `release_golden_record_notifications` (secret key only) touch it.
  - Embeds name the foreign key (`profiles!golden_records_user_id_fkey`). Neither table is in the `reporting` views.
- **Likes on comments** (`comment_likes` and `mix_comment_likes`, 2 January 2027): one per person per comment or reply, on any comment you can read, your own included.
  - Who liked a comment is never shown, so you read only your own rows, and so does the post's owner. `comment_like_counts(comment_ids)` and `mix_comment_like_counts(comment_ids)` give the number, whether you're one (`liked_by_you`) and whether the post's owner is (`liked_by_author`, never for their own comment), for comments the caller can read that have likes. At most 200 IDs (22023).
  - `user_id` points at `auth.users`, not `profiles`, on purpose: a table linking comments to profiles would make every embed of a comment's author ambiguous, and Supabase would refuse it.
- **Midweek Mix** (`mix_prompts`, `mix_answers`, `mix_comments`, `mix_likes`, `mix_views`; the plan is `docs/specs/midweek-mix.md`).
  - **Nothing is ever deleted,** except your own like (unliking) and a draft prompt an admin clears. Signed-in people can't delete anything else, their own comments included, and a prompt with answers can't be deleted even with the secret key.
  - **Likes** (`mix_likes`, 20 December 2026) follow the rules for `likes` on posts: one per person per answer, only on an answer you can read, never your own; you see every like on answers you can read. Nobody can change a like, inserts name only `answer_id` and `user_id`, and nobody is notified. Embeds name the foreign key (`profiles!mix_likes_user_id_fkey`).
  - **Prompts** are planned on the admin centre's Midweek Mix page (1 January 2027), one per Tuesday, each a draft or confirmed (`confirmed`). **A draft is never released:** anything that decides whether a prompt is out must check `confirmed` as well as `opens_at`, above all code using the secret key. `confirmed` is true by default, so prompts added by hand (only `opens_on`, a Tuesday, and `prompt`) or by the test scripts still go out.
    - `admin_mix_schedule()` gives this week and the next 8. `admin_save_mix_draft`, `admin_confirm_mix_prompt` and `admin_unconfirm_mix_prompt` are the only way to change them through the API. They never change a date, and refuse a date off the schedule or unusable words (22023) and a week whose state doesn't allow it (55000).
    - A draft can be confirmed until its Friday close; once its Tuesday has started, confirming opens it at once. A prompt that has opened can't be changed. Clearing a draft deletes its row.
    - `private.mix_week_times` and the trigger below hold the same times: change both together.
  - **Prompt times.** A trigger fills in `opens_at` (Tuesday 00:00:00) and `closes_at` (Friday 23:59:59; Thursday for prompts before 29 December 2026), Brisbane time, and works them out again if the date is corrected. They can be null only in the generated types, never in the table. Nobody signed in can read a draft, or a prompt before `opens_at`, so the current mix is the readable prompt with the latest `opens_at`.
  - **Answers** have the same song columns and limits as `picks`, so a new song column on one needs adding to both. There's one per person per prompt, added only while it's open.
  - **See before you answer** (31 December 2026, in place of "answer to see"). You read a connection's answer once its prompt has opened, whether or not you've answered it (`private.my_mix_prompt_ids()`). Comments, likes, views, listens and Spotify opens follow.
  - **The song is final.** Column grants let people change only `caption` (at any time), and a trigger stops even the secret key changing `spotify_track_id`, `prompt_id` or `user_id`.
  - **`mix_answerers(p_prompt_id)`** says which of the caller's connections have answered: ID, name and photo only. The site no longer uses it; it can be dropped once the version without it is live.
  - **Comments** follow the answer's rule. **Views** are readable only by the viewer.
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
  - **Adding friends.** `add_friends_to_group(p_group_id, p_friend_ids)` (at most 200 at a time) refuses (42501) anyone who isn't in the group, quietly leaves out people who aren't the caller's friends, have turned it off or are already in, and returns the IDs really added. `friends_to_add(p_group_id)` gives a member their friends who aren't in yet: `person_id`, `person_name`, `person_photo` and `can_add`.
  - **The setting** is `preferences.friendsCanAddToGroups`; only `false` turns it off. `can_add` is the only way anyone else learns it, and only your friends do.
- **`unseen_group_adds`.** One row for each group a friend has added someone to, until they open it. Written only by `add_friends_to_group`; each person reads and deletes only their own. It hangs off the membership, so leaving or being removed clears it. It doesn't say who added them, and nothing else does.
- **`friend_requests`.**
  - There's at most one per pair.
  - A request is removed once it's accepted, declined or cancelled, or once the two people become friends some other way.
- **`app_settings`.** One row: `owner_id` and the `auto_friend_owner` switch. Account owners edit it in Supabase's Table Editor.
- **`push_subscriptions`.** One row per device. Only the real notification services (Apple's, Google's, Mozilla's and Microsoft's) are accepted.
- **`notification_settings`.** One row per user. No row means everything is on.
- **`sent_notifications`.** The scheduled notifications already sent (`kind`, `reveal_at`), so each goes out once. For `mix_open` and `mix_closed`, `reveal_at` holds the prompt's `opens_at`.
- **`sent_announcements`.** One-off announcements already sent or being sent (`announcement`, `sent_at`, `devices`), written before sending so each goes out at most once. No rules at all: only the secret key reads or writes it (see "Announcements" in `.claude/rules/notifications.md`).
- **`admins`.** The accounts that may open the admin centre. Managed only with the secret key (the Table Editor), like `app_settings`. `is_admin()` answers for the caller (false when logged out).
- **`activity_days`.** One row per person per Brisbane date: `visits` and `last_seen_at`. Written only by `record_visit()` (from `POST /api/activity`): less than 30 minutes since last seen continues a visit, otherwise it's a new one, and activity past midnight makes the new day's row with 0 visits. The admin centre's pages never send it, so time spent only there isn't a visit. Kept for good.
- **`activity_hours`** (1 January 2027). The hours (0–23) of each Brisbane date a person opened Radia or came back to it, once each, for the admin centre's usage heatmap. Written only by `record_visit()`, in the same call as `activity_days`: a return within 30 minutes isn't a new visit, but still counts for its hour. Kept for good, and never added to the `reporting` views.
- **`reveal_opens`** (31 December 2026). When each picker's Feed first showed a reveal's picks (`user_id`, `reveal_at`, `opened_at`), for the reveal open rate. Written only by `record_reveal_open(p_reveal_at)` (from `POST /api/reveal-opens`), which keeps the caller's first open and silently ignores a reveal that hasn't happened or that they didn't pick for. `app_settings.reveal_tracking_started_at` is when it began, so earlier reveals have no open rate.
- **`feedback`** (31 December 2026). Answers to the "Leave feedback" survey, a row each time someone sends it: three ratings (`enjoyment` and `ease` 1–5, `recommend` 0–10) and two texts (`improvement`, `problem`, at most 1,000 characters), all optional but never all empty. Nobody reads or writes it through the API, the sender included.
  - `send_feedback(…)` saves it as the caller, trimmed. It refuses a blank or invalid survey (22023), an unconfirmed name (42501) and an 11th in 24 hours (54000).
  - `has_sent_feedback()` answers for the caller only.
  - `admin_feedback_summary()` (counts and averages over every response) and `admin_feedback()` (the latest 500, with the sender's ID and name) are for admins only.
  - Never add it to the `reporting` views.
- **`timings`.** How long searches, previews and page loads took (`kind`, `ms`, `ok`, `detail`; the kinds are in `src/features/analytics/timings.ts`). Written only by `record_timings(p_events)` (1 to 20 events, all or nothing, always for the caller). `purge_old_timings()` (secret key and Cron only) deletes them after 90 days, nightly.
- **`post_counts(pick_ids)`** gives a profile grid's numbers: for each revealed pick the caller may see (at most 200 IDs), its total likes, comments and listeners (not the poster). The totals are everyone's, including people the caller isn't connected to, but only as numbers, never who. `security definer`; never answers for an upcoming pick.
- **The admin centre's functions** (`admin_daily_activity`, `admin_user_totals`, `admin_pick_rate`, `admin_users`, `admin_timing_summary`, `admin_timing_daily`, `admin_timing_breakdown`, `admin_mix_prompts`, `admin_mix_timeline`, `admin_mix_schedule`, `admin_save_mix_draft`, `admin_confirm_mix_prompt`, `admin_unconfirm_mix_prompt`, `admin_gif_comment_counts`, `admin_gif_comment_total`, `admin_notification_stats`, `admin_retention_weeks`, `admin_cohorts`, `admin_usage_heatmap`, `admin_golden_record_weeks`, `admin_daily_golden_records`, `admin_golden_record_months`, `admin_feedback_summary`, `admin_feedback`) are `security definer` and refuse (42501) anyone who isn't an admin, through `private.require_admin()`. They return names, sign-up methods, dates, counts and timing percentiles only: never email addresses, songs, captions, comment text, or whether a particular person has picked for the upcoming reveal. (`admin_feedback` is the one that returns text people wrote, and they're told so.) Percentiles are continuous and rounded half up. `admin_daily_activity(null, p_to)` goes back at most 999 days, so it fits the Data API's 1 000-row answers. `record_timings` refuses (54000) a batch that would take the caller past 200 timings in the last hour.
- **`admin_notification_stats()`** (the admin centre's `/admin/notifications`) gives admins one row of totals about people with a confirmed name, each counted once: confirmed (any row in `push_subscriptions`, whatever they answered), else by `preferences.notificationsAnswer` (`later`, `declined`, or `no_answer`). `lost` is answered `"on"` with no device left, and is part of `no_answer`. Also devices by service, and the kinds switched off by confirmed people.
- **`admin_retention_weeks(p_latest, p_weeks)` and `admin_cohorts(p_latest, p_weeks)`** (the Overview's retention charts and cohort table) cover the 1 to 26 reveals, 7 days apart, ending at `p_latest`, and refuse (22023) a reveal still to come, so they never show how many are locked in. An account's first reveal is the first at or after it was created, however soon. `opened` is null for a reveal before tracking began or under 24 hours old.
- **`admin_usage_heatmap(p_from, p_to)`** (the Overview's "When people use Radia") gives 168 rows, by weekday (1 Monday) then hour: how many different people visited (`activity_hours`), first saved a pick (`picks.created_at`) and answered the Midweek Mix (`mix_answers.created_at`) between two Brisbane dates. It never counts a pick for a reveal still to come. `visits_since` is the first recorded day, null before there is one.
- **`admin_golden_record_weeks(p_latest, p_weeks)`** (the Overview's golden record rate) covers 1 to 26 reveals and refuses (22023) one still to come. `eligible` is everyone who gave one, plus every account that existed at the reveal and is connected now to someone else whose pick was in it.
- **`admin_users(p_latest)`** (the Users table) adds each person's retention over the reveals they were eligible for: `p_latest` and those exactly 7 days apart before it, at or after they joined. That's their picks, the latest 4, their streak (as `pick_streaks` counts it), their first reveal, their tracked picks opened within 24 hours, and how many reveals ago they last picked. It refuses (22023) a reveal still to come, and without `p_latest` those columns are null.
- Nobody reads `admins`, `activity_days`, `activity_hours`, `reveal_opens` or `timings` through the API, their own rows included: only the admin centre's admin-only functions do. New tables need `grant all … to service_role` (the test project doesn't grant it by default).
- **Reporting views** (31 December 2026). The `reporting` schema holds read-only views for the co-owners' weekly report, and the `radia_reporter` login can read those and nothing else.
  - People and groups are anonymous IDs, the same from week to week, made with the salt in `private.reporting_salt` (which the login can't read). They're anonymous by ID only: in a group this small, a pattern of dates could still point to someone, so treat what the views return as private.
  - Never add names, emails, photos, songs, captions, comment text, group names or exact times, or anything about a reveal still to come or a Midweek Mix still open.
  - The views run with their owner's rights, so row-level security doesn't apply inside them: each view must leave out what it shouldn't show.
  - The schema isn't in the Data API's list, and `anon`, `authenticated` and `service_role` have no access to it.
  - The migration makes the login without a password, so it can't be used until a co-owner sets one on that project (`alter role radia_reporter with login password …`), never in the code. `alter role radia_reporter nologin` turns it off.
  - **One gap we can't close:** Supabase opens `pg_net`'s tables and functions (the `net` schema) to every database login, and owns them, so nothing here can revoke that. A queued notification check briefly holds the timer's key in `net.http_request_queue`. So keep the login's password as private as a live key, run its queries in a read-only transaction (which refuses outgoing requests), and never query `net`.
- **Radia Agents** (2 January 2027, `docs/specs/radia-agents.md`). Only admins and the secret key may call what reads, and only the secret key what writes.
  - **`agent_query(p_sql)`** runs one `select` on the `reporting` views, as the `radia_agent` role (no login, and rights to those views only), for 10 seconds and 200 rows at most (fewer if they're very wide).
    - `agent_query` refuses more than one statement, and comments, dollar quotes and escapes, which could hide where quoted text ends.
    - `private.agent_run_query` then makes the query a temporary view, which runs nothing, and reads from its stored form every table, function, operator and type it refers to. Only what's listed there is allowed: ordinary selects (`parts`), ordinary types (`types`), the `reporting` views and harmless built-in functions, and that same view is what's read. A rights check alone wouldn't do, as every role can read the system catalogues and use `net`.
    - **Nothing of a query or its results may be in an error it raises,** as Postgres writes errors to its log. Refusals have fixed words, and a mistake in the query comes back in the `problem` column.
    - To allow another built-in function, add it to the list there only if it can't read a table or a setting, send anything, or run text as SQL. Never grant `radia_agent` anything outside `reporting`.
    - A new reporting view needs `grant select … to radia_agent` too, any new column type added to `types`, and a line in the `query_analytics` tool's description.
  - **`agent_pull_requests`** is copied from GitHub by `agent_save_sync` (nightly at 03:45 Brisbane, Mondays at 13:15, and "Sync now"). A sync that began reading before the last one saved is ignored. GitHub needs no key, but it limits requests by address and Vercel's are shared: if syncs fail with "GitHub answered 403", set `GITHUB_TOKEN` in Vercel (a token that only reads public repositories). Open ones are kept only from people with access to the repository, as anyone can open one with text meant to mislead the agent.
  - **`agent_spending`** has a row per Claude call, in millionths of a US dollar. `agent_set_aside` takes the most a call could cost before it's made and gives null past the month's limit; `agent_settle` replaces it with the real cost. The limits are also in `src/config.ts`, and the database rules check they match.
  - **Chats** (`agent_chats`, `agent_messages`) are shared: `agent_list_chats()` and `agent_read_chat(p_chat_id)` give every admin all of them. Only whoever started one can delete it (`agent_delete_chat`, 42501 otherwise), and `agent_purge_chats()` (nightly Cron) deletes those with no message for 90 days.
    - Only the server writes them, for the admin it names: `agent_start_answer` saves the question and makes its answer the chat's current one (55006 while another is under way, for 6 minutes at most), `agent_add_messages` adds finished steps, all or none (55000 once the answer isn't the current one), and `agent_finish_answer` frees the chat.
    - `content` is Claude's own message content, and is never changed: Claude refuses a chat whose past was edited. It's put in `jsonb`'s own key order before it's first sent (`canonical` in `src/features/agents/messages.ts`), so the prompt cache still matches when it's read back. An empty `content` is an attempt that was paid for but gave nothing to keep: it's there for its cost, and is never sent to Claude.
  - **Plans** (`agent_plans`, `agent_list_plans()`) outlive their chat. Only whoever first asked for one can delete it (`agent_delete_plan`), though anyone replying in the same chat can have it replaced (`agent_save_plan`).
  - **Weekly reports** (`agent_reports`, one per reveal, and `agent_recommendations`) are read with `agent_list_reports()`, `agent_read_report(p_reveal_date)` and `agent_list_recommendations(p_reveal_date)`. Any admin can mark a recommendation (`agent_mark_recommendation`).
    - Only the server writes them. `agent_start_report` makes the report one run's own (nothing comes back while another is under way, for 6 minutes at most, or once it's published). `agent_save_report_step`, `agent_publish_report` and `agent_report_failed` need that run's ID (55000 otherwise). The third failed try marks it as failed.
    - Its messages are never changed while it's being written, like a chat's, and are emptied when it's published.
    - `private.write_agent_report()` is the timer, on Mondays only. It calls the app with the notifications' password, so it does nothing on the test project.
    - **The dashboard's figures functions let the secret key in too** (`private.require_admin_or_server`), as nobody is logged in when a report is written. `admin_users`, which has names, and `admin_feedback`, which has what people wrote, don't. Instead of the first, the server uses `agent_join_days()`, which gives only how many joined each day.
  - An account that goes leaves its chats, plans and what it marked behind, with no name.
  - As with queries, **nothing that was asked or answered may be in an error** these functions raise. Never add these tables to the `reporting` views.
- **Auth hook.** `before_user_created(event)` is Supabase's "before user created" hook: it allows Google accounts and accounts marked `created_by: radia-server`, and refuses the rest with a 403. Only `supabase_auth_admin` and `service_role` may run it. Supabase doesn't run the hook for accounts made with the secret key (server sign-up, scripts), so the mark is a label rather than what lets them through. `handle_new_user` names a new profile from `display_name`, then Google's `full_name`, then `name`.
- **Storage.** Profile photos are in the private `avatars` bucket.
- **Database functions** make changes wherever the rules need it: sign-up connections, friend requests and groups.

## Writing a migration

1. Agree it in the group chat first (one person at a time), and pull `main` before you start.
2. Write it in `supabase/migrations/`.
3. Run `npm run test:db` (Claude: the test server's `run_checks` with `steps: ["db"]`). It builds a local database from the migrations, this one included, so nothing needs applying first. Add cases with a stranger, a friend and a group-mate for any new rule.
4. Apply it to the **test** project only (`supabase db push`). Previews and `npm run dev` use it.
5. Regenerate `src/lib/database.types.ts`, then `supabase/schema.sql` with `npm run db:schema` (needs Docker running and `npx supabase login` once).
6. Run `npm run test:db -- --shared` once before merging (Claude: `steps: ["db-shared"]`), to check the test project itself.
7. **Never delete or rewrite real people's data.** 

## Rolling out in steps

If code on `main` would break with the new database, release in steps, as was done for likes:

1. first, a code change that works with both the old and the new database;
2. then the migration;
3. then the rest.


