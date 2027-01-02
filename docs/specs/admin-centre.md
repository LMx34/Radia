# Master spec: the admin centre

The plan for the whole feature, split into three `/feature` runs on one branch (`ben/feat-admin-centre`) and one pull request at the end. Each run has its own detailed spec in `.claude/tdd/<run>/spec.md` (git-ignored), written from this file.

## Goal

The app's owners (Ben, Lewis, Sidd) want to see how Radia is used and how fast it feels, without opening Supabase: a private admin centre at `/admin` with three pages, Overview, Users and Performance. Only admin accounts can open it, and the database refuses its data to everyone else.

## Decisions (agreed with Ben, 6 December 2026)

| Question | Decision |
|---|---|
| Access | **Admin accounts.** A list of admin accounts in the database. You log in to Radia as normal; `/admin` opens only for those accounts and shows "not found" to everyone else. No separate shared password. |
| "Log-ins" | **Visits.** A visit is opening (or returning to) the app while logged in after 30+ minutes without activity. "Last logged in" becomes "last seen". |
| Active user | Anyone who opened the app while logged in that day (Brisbane date). |
| % picked this week | Picks so far for the **upcoming** reveal, as a count only (never which song), out of accounts that exist now. Compared with **last week's final** figure: picks for the latest revealed week, out of accounts that existed at that reveal. |
| Latency rating | **Tiered percentiles** over the last 7 days, per key action with a target time T: excellent if p99 ≤ T, good if p95 ≤ T, okay if p90 ≤ T, otherwise bad. The overall rating is the worst of the key actions. Targets live in `src/config.ts`. |
| Retention | Raw timings kept **90 days**, then deleted by a nightly database job. Daily activity per person is kept for good (it's small). |
| Charts | Drawn by hand in SVG with the Mauve dusk tokens. No new chart library. |
| Split | Three runs on one branch, one pull request at the end. |

## Run 1: collecting the data, and admin access (`admin-centre-collect`)

- **Admin accounts:** an `admins` table (managed in Supabase's Table Editor, like `app_settings`), and `is_admin()` for the caller.
- **Activity:** `activity_days` (per person per Brisbane day: visits and last seen), filled by `record_visit()`. The app calls it through `POST /api/activity` when a logged-in person opens the app or comes back to it. The admin centre's own pages never call it (December 2026), so time spent only there isn't a visit or an active day.
- **Timings:** a `timings` table (kind, milliseconds, ok, small detail, when, who), filled by `record_timings(events)`.
  - From the browser, through `POST /api/timings`: song search round trip, friend search round trip, preview start (tap → sound), and page loads (time to first byte, first contentful paint, largest contentful paint, per page).
  - From the server, after the response is sent: the song search, people search and Deezer preview routes.
- **Retention:** `purge_old_timings()` runs nightly (Supabase Cron) and deletes timings older than 90 days.
- **Admin gate:** `/admin` with a layout that 404s for non-admins and links to the three pages (empty for now).
- Nobody but admins (through the admin functions of runs 2 and 3) can read activity or timings, their own included.

## Run 2: Overview and Users (`admin-centre-overview-users`)

- **Admin-only database functions** (each refuses non-admins):
  - daily active users between two dates;
  - total accounts, and new accounts per period;
  - picks for the upcoming reveal so far, and for the latest revealed week (counts and eligible accounts);
  - the users list: name, sign-up method (from the login provider: email today, Google later), account created, last seen, visits in the last 7 and 30 days, friends, groups, picks (revealed weeks only, so it never shows who's locked in), likes given, comments written. No email addresses, no songs.
  - timing percentiles (p50, p90, p95, p99, count) per kind over a period, which also feeds the Overview's latency rating.
- **Overview page:** total users, a daily-active-users chart (30 / 90 days / all), % picked so far for the upcoming reveal vs last week's final, and the latency rating with its p90/p95/p99 per key action.
- **Users page:** the table (with each person's activity score after "Last seen"), most recently seen first, sortable by any column (tap the header to toggle), with filters (name search, sign-up method, active in the last 7 days / inactive, has picked this month).
  - **Retention columns** (31 December 2026), after "Picks": pick rate, last 4 reveals, streak, first reveal, and reveals opened within 24 hours, over the reveals since they joined ("–" with nothing to measure yet). The Picks filter's "Slipping" shows people who have picked before but missed the last two reveals.
- **No link** to the admin centre in the app: admins type `/admin` (Ben's choice).
- **A rate cap on timings:** `record_timings` refuses a batch that would take the caller past 200 timings in the last hour (normal use is a few dozen a day).
- **Latency targets** (in `src/config.ts`): song search 1s, friend search 600ms, preview start 1.5s, page load (largest contentful paint) 2.5s.
- **Extra database checks** from run 1's code review: two simultaneous `record_visit()` calls count one visit; a `user_id` inside a timing event is ignored; `detail` refuses accented letters and a trailing newline.

## Run 3: Performance (`admin-centre-performance`)

- **Admin-only database function** for timings per day per kind (p50/p90/p95/p99 and count), and a breakdown by detail (page, preview provider, ok/failed).
- **Performance page:** for song search, previews, friend search and initial loads: the current p50/p90/p95/p99 against the target, the rating, a trend chart over 7 / 30 / 90 days, the failure rate, and the client vs server split where both are measured. Page loads broken down by page.

## Later: Notifications (`notification-reconfirm`, 29 December 2026)

- **Notifications page** (`/admin/notifications`): a pie chart of where everyone stands (Confirmed, Maybe later, Don’t ask again, No answer yet), people with notifications on, people who've lost them, registered devices by service, and the kinds switched off. Totals only, from `admin_notification_stats()`.

## Later: golden records (1 January 2027)

- **On the Overview,** from the reveal on 3 January 2027: two cards ("Gave a golden record this week" and "Golden records given · last 7 days") and two charts ("Golden record rate per week" and "Golden records per day", by the day each was first given).
- **On Users:** "Golden records given" and "Golden records received" (all time), after "Comments".
- Counts only, from `admin_golden_record_weeks()`, `admin_daily_golden_records()` and `admin_golden_record_months()`. They're loaded apart from the rest (`data/golden-records.ts`), so if they fail, the Overview says so and still shows everything else.

## Later: retention on the Overview (`admin-retention-charts`, 31 December 2026)

- **Weekly charts** with people as columns and a percentage as a line on a second axis: the submission rate, last week's pickers who picked again, new accounts that picked in their first reveal, and the reveal open rate (pickers who opened the Feed within 24 hours of the reveal). They follow the period, up to 26 weeks.
- **Reveal opens** are recorded from the day the migration went live (`reveal_opens`), so the open rate starts with the first reveal after that. A reveal appears once it's 24 hours old.
- **Picks by join week:** a cohort table with a row per join week and the share who picked in weeks 1, 2, 3… Week 1 is their first reveal. Always the latest 26 join weeks at most.
- Counts and dates only, from `admin_retention_weeks()` and `admin_cohorts()`. They're loaded apart from the rest, so if they fail, the Overview still shows.

## Later: Feedback (`user-feedback`, 31 December 2026)

- **Feedback page** (`/admin/feedback`): the number of responses to the "Leave feedback" survey, each rating's average, and the latest 500 responses, newest first, with who sent each, when, and every answer. From `admin_feedback_summary()` and `admin_feedback()`.
- **The survey** is in `src/features/feedback/`. Its questions are in `rules.ts`, which the page uses too.

## Later: when people use Radia (`usage-heatmap`, 1 January 2027)

- **A heatmap on the Overview,** between "GIF comments per day" and "Picks by join week": days across, hours down (Brisbane time), each cell the number of different people over the page's period.
- **Its "Show" dropdown** switches between visits, song picks (when each was first saved, revealed weeks only) and Midweek Mix picks, in the browser.
- **The hour of each visit** is recorded in `activity_hours` from the day the migration went live, so visits start empty. Picks and Midweek Mix answers already had their times.
- Counts only, from `admin_usage_heatmap()`, loaded apart from the rest, so if it fails, the Overview still shows.

## Later: Radia Agents (2 January 2027)

- **Radia Agents page** (`/admin/agents`): the chat, the weekly reports, saved plans, this month's spending on Claude and the pull request history. Its own plan is `radia-agents.md`, and its code is in `src/features/agents/`.

## Privacy

- Admins see names, counts and timings. Never email addresses, songs, captions, comments' text or anyone's upcoming pick. The one exception is what people write in the feedback survey, which says who will read it.
- Activity and timings are only ever written for the logged-in caller, through functions that check what's stored.
- Every admin page checks admin status on the server, and every admin database function checks it again, so a non-admin gets nothing even by calling the database directly.

## How the code is organised

Everything is in `src/features/admin/`, and each page in `src/app/admin/` puts its parts together. Pages import data from `data` and charts from `charts` (their `index.ts`), not from the files inside.

| Where | What it holds |
|---|---|
| `data/` | One file per page's figures. Each calls the database's `admin_*` functions through `loadRows` or `loadRow` (`data/call.ts`), which log and throw on a failure. |
| `charts/` | One file per chart. `parts.tsx` has what they share: axes, gridlines, tooltip, legend, frame and the table for screen readers. |
| `data-table.tsx` | `DataTable` and `Column`: a column's heading and its value, defined together. |
| `overview-parts.tsx` | The Overview's repeating cards and panels: `WeeklyTotalCard`, `DailyPanel` and `WeeklyPanel`. |
| `ui.tsx` | The building blocks for every page: headings, panels, KPI cards, the card and table styles, `LoadFailed`. |
| `numbers.ts`, `dates.ts`, `format.ts` | Percentages and "–", Brisbane days, and how counts, times and dates are written. |

To add:

- **a daily metric on the Overview:** a `load…` part in `data/overview.ts`, then a `WeeklyTotalCard` and a `DailyPanel` on the page;
- **a column:** one entry in the list of columns, in `users-view.tsx` (Users) or `mix-prompt-table.tsx` (Midweek Mix);
- **a chart:** a file in `charts/` built from `parts.tsx`, exported from its `index.ts`;
- **a page:** a route in `src/app/admin/` that calls `requireAdmin()` first, then `loadOrNull` with `LoadFailed`, and a link in `nav.tsx`.

`DataTable` is for server components only, as its columns are functions. The Users table sorts in the browser, so it draws its own.
