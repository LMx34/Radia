---
paths:
  - "src/features/notifications/**"
  - "src/app/api/notifications/**"
  - "src/app/(app)/settings/**"
  - "src/features/settings/**"
  - "scripts/setup/notifications.mjs"
  - "scripts/tests/notifications/notifications.mjs"
  - "public/sw.js"
  - "src/config.ts"
---

# Notifications

Web Push, with the `web-push` library.

## The kinds

| Kind | When, and to whom | Text | Tapping it opens |
|---|---|---|---|
| Last call (under the reminder switch) | From 24 hours before the reveal (Saturday 1pm Brisbane) until the Sunday reminder is due, once per reveal, only to people who haven't picked | "You haven’t picked your song of the week yet, but 7 of your friends have, including Sam, Mia and Jo. Less than 24 hours left!" (see "The pick reminders") | The song picker |
| Sunday reminder | 3 hours before the reveal (10am Brisbane), only to people who haven't picked | "You still haven’t picked your song of the week, but 7 of your friends have, including Sam, Mia and Jo. Get yours in before 1pm!" (see "The pick reminders") | The song picker |
| The reveal | At the reveal, to everyone | "They’re out! Come and see what songs your friends have been loving this week" | The Feed's reveal |
| Friend request | When one is sent | "Sam sent you a friend request" | People |
| Request accepted | When one is accepted | "Sam accepted your friend request" | The friend's profile |
| Added to a group | When a friend adds someone to a group, each time (never for joining with a code) | "Sam added you to Sunday Club" | The group's page |
| Comment | When someone comments on your song, to its owner only (never about your own comments) | "Sam commented on your song: [the start of the comment]" | The post's page |
| Golden record | 15 to 30 minutes after someone gives your song theirs, if it's still there, to the song's owner only | "Sam made your song their golden record" | The post's page |
| Midweek Mix out | From 8am Brisbane the morning after the prompt opens (Tuesday 8am) until it closes, never between midnight and 8am, once per prompt, to everyone | "Midweek Mix is out! Submit your answer to the prompt: “[the prompt]”" | `/mix` |
| Midweek Mix closed | As it closes (Friday 23:59:59 Brisbane, so about midnight), or up to 12 hours later if a check is missed, once per prompt, to everyone | Headed "Midweek Mix": "Submissions have closed. Check out what your friends answered." | `/mix` |
| Reply (under the comments switch) | When someone replies to your comment, on a post or a Midweek Mix answer (never about your own replies) | "Sam replied to your comment: [the start of the reply]" | The post's page, or the answer's story (`/mix?person=…`) |

## The pick reminders

The last call and the Sunday reminder say how many of the person's friends have picked, and name up to three, closest first (Ben, 1 January 2027).

- **The words** are in `MESSAGES` (`src/features/notifications/server.ts`), and change with the count: one friend ("but your friend Sam has"), two or three ("2 of your friends have: Sam and Mia"), four or more ("including Sam, Mia and Jo"), or none yet ("neither have your friends. Be the first to lock in").
- **Plain words.** Someone with no friends gets "There are less than 24 hours left until the final reveal. Get your picks in now." or "Don’t forget to submit your song of the week before 1pm today :)". So does everyone if the friends can't be looked up: that's logged, and never stops or repeats a reminder.
- **Only friends who've picked** are counted or named, never group-mates who aren't friends. If the closest friend hasn't picked, the next closest who has comes first.
- **Who's closest** is worked out by `reminder_friends` in the database, from posts and Midweek Mix answers:

  | | You, on theirs | Them, on yours |
  |---|---|---|
  | Comment or reply (the newest 3 per post or answer) | 3 | 1.5 |
  | Like | 2 | 1 |
  | First listen | 1 | not counted |

  - The last 28 days count in full, the 28 before that count half, and older than that nothing.
  - Ties go to more shared groups, then the newer friendship (the oldest is often the owner, whom new accounts are friends with automatically), then the lower user ID.
  - **Their listens to you never count,** because nobody is told who listened to their song and a name could hint at it. Never show anyone a closeness score.

## Comments

- **When.** As the comment is saved (`postComment`), not by the timer, and after the person commenting has their reply, so it never slows them down. If the pick's owner can't be looked up or the notification can't be sent, the comment still stands.
- **The start of the comment** is on one line (spaces and line breaks become one space), whole up to 40 characters, or its first 40 and "…". An emoji, a flag or an accented letter counts as one character and is never cut.
- **Stacking.** Each comment has its own tag (`comment-<comment id>`, or `reply-<comment id>` for a reply), so several stay on the phone rather than replacing each other.
- **Replies** (20 December 2026, `MESSAGES.reply`). The person replied to (the writer of the comment or reply tapped) gets "replied to your comment". On a post, its owner still gets "commented on your song", unless the owner is the one replied to (then only the reply), and never yourself. Midweek Mix originals still notify nobody; only replies do.
- **GIF comments** (21 December 2026). A comment or reply with only a GIF reads "…: GIF" ("Sam commented on your song: GIF"); with words, the words show as usual.
- **Privacy.** The pick's owner is looked up with the commenter's own login, so row-level security still applies. Comments are only possible after the reveal, so this never points at an unrevealed pick.
- **The switch** is "Comments on your song" (it covers replies too) (Lewis's wording, 7 December 2026), `notification_settings.comment`.

## Added to a group

(Lewis, 2 January 2027.)

- **When.** As they're added (`addFriendsToGroup`), after the person adding has their answer. Only the people `add_friends_to_group` says were really added are told, so adding someone who's already in tells nobody.
- **Every time.** Being added back after leaving or being removed tells them again. Each has its own tag (`group-add-<group id>-<time>`), so a newer one never quietly replaces an older one.
- **Who added them** is only ever in this notification. It isn't stored or shown anywhere else.
- **The switch** is "Added to a group" (`notification_settings.group_add`). It's separate from "Friends can add me to groups" (see "Adding friends" in `friends-and-groups.md`).

## Golden records

(Ben, 1 January 2027.)

- **When.** The timer sends them (`sendGoldenRecords`), last, so a problem with them never stops the weekly or Midweek Mix ones. `claim_golden_record_notifications(p_now)` in the database gives the choices that have stood for 15 minutes to 12 hours, so one moved or taken back before then tells nobody.
- **Once per giver per song, for good,** however often they move it away and back. The person who loses one is never told.
- **Claimed first, then sent.** The claim records them in `golden_record_notifications`. If sending can't start, `release_golden_record_notifications` gives them back for the next check.
- **Stacking.** Each giver has their own tag (`golden-record-<pick id>-<giver id>`).
- **The switch** is "Golden records" (`notification_settings.golden_record`).

## Announcements

One-off app updates, sent once to every device with notifications on, whatever its switches say (Lewis, 14 December 2026). They aren't one of the kinds above and have no switch.

- **The first** was the Midweek Mix's launch: "A new way to share music, check out the first Midweek Mix!", opening `/mix`, at 8:30am Brisbane on Tuesday 15 December 2026 (22:30 UTC on the 14th).
- **The text** is `ANNOUNCEMENT` in `src/features/notifications/server.ts`, and `sendAnnouncement` sends it. A new announcement needs a new `name`, because the name is its row in `sent_announcements`.
- **At most once ever.** The row is written *before* sending, so a second call, a retry or two calls at once send nothing. If sending can't start (no keys, or the devices couldn't be read), the row is removed so a later call can try. Once delivery has started, the row stays.
- **The address** is `POST /api/notifications/announcement`, with `Authorization: Bearer <ANNOUNCEMENT_SECRET>`. That password lives only in Vercel (Production) and in the repository's Actions secrets, and anything shorter than 32 characters refuses everyone. It sends only when called with no query string: anything else (such as `?dry=1`) is a dry run, which sends and records nothing and says how many devices it would reach and whether it has already gone. "Already sent" comes with the device count, which is empty while another call is still sending (or if it stopped part way).
- **The schedule** is `.github/workflows/announcement.yml` (GitHub Actions, which only runs schedules from `main`). It can also be run by hand from the Actions tab, as a dry run (the default) or a real send. GitHub can start a scheduled run some minutes late. Remove it once the announcement has gone out.

## The weekly report

Radia Agents' weekly report tells every admin, and nobody else, once it's published (`sendReportReady`, 2 January 2027): "The weekly report is ready", with its headline, opening the report's page. Like announcements, it isn't one of the kinds above and has no switch. Test and imported reports never send it.

## Switches

- **Turning them on.** Each person turns notifications on per device, in the first-run setup or in Settings. Both use `src/features/notifications/push-device.ts`, and both save the account's answer (see "Step 2" in `first-run-setup.md`). They can't be on by default: the phone always asks first.
- **Kinds.** Each kind has its own switch, and all are on by default.
- **Settings** has the device button, the switches, a test button and the iPhone hint.
- **On iPhone,** notifications only work once Radia has been added to the Home Screen and opened from there (iOS 16.4 or later).

## Timing

- **Where it comes from.** The weekly notifications are timed from `REVEAL_SCHEDULE` in `src/config.ts`, so they move with it. The reminder's 3 hours is `REMINDER_HOURS_BEFORE_REVEAL`, and the last call's 24 hours is `LAST_CALL_HOURS_BEFORE_REVEAL`.
- **The last call isn't held to an hour** (Ben, 26 December 2026): a late check, or the first check after a release on a Saturday afternoon, still sends it, until the Sunday reminder takes over.
- **The Midweek Mix ones** follow the current prompt's own `opens_at` and `closes_at` (`mixNotificationsDue`). "Out" goes at 8am Brisbane the morning after it opens (`morningAfter`), so nobody is woken at midnight. A prompt confirmed late goes at the next check, or at 8am if it's confirmed overnight (1 January 2027). Drafts are never announced. "Closed" goes as it closes, at the timer's next check (Lewis, 30 December 2026). A test prompt that opens and closes in one afternoon gets no "out". The 12-hour limit on "closed" means a late release never sends a stale one. If the prompt can't be looked up, the weekly ones still go and nothing about the mix is recorded.
- **The Midweek Mix switch** is "Midweek Mix" (`notification_settings.mix`), covering both. The reminder switch is "Pick reminders", covering the last call and the Sunday reminder.
- **The timer.** Supabase Cron asks the app (`/api/notifications/scheduled`) every 15 minutes whether anything is due.
  - Vercel's free timers can run up to an hour late, so they aren't used.
- **Only once.** Each scheduled notification is recorded in `sent_notifications` before it's sent, so it goes out only once (kinds `reveal`, `reminder` and `last_call` keyed by the reveal; `mix_open` and `mix_closed` keyed by the prompt's `opens_at`).

## Keys

- **Where they live.** The keys are kept only in each Supabase project's Vault, never in the code.
- **Test.** `npm run notifications:setup` sets up the test project. Its timer runs but calls nothing, because the test project has no site address.
- **Live.** It has already been set up. Running the setup again changes nothing, and it never replaces the keys, because replacing them would stop every device's notifications.
