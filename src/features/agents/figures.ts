import "server-only";
import {
  loadGoldenRecords,
  loadMixPrompts,
  loadNotificationStats,
  loadOverview,
  loadPerformance,
  loadRetention,
  type ActivityRange,
} from "@/features/admin/data";
import { clientFor, loadRow, type LoadAs } from "@/features/admin/data/call";
import { firstDayOf } from "@/features/admin/data/range";
import { brisbaneDay } from "@/features/admin/dates";
import { asTable } from "./text";

// The admin centre's figures as text for the agent, one section at a time.
// They're the same loaders as its pages, so the numbers always agree.
//
// Left out on purpose: names, what people wrote, the Midweek Mix schedule,
// and anything about an upcoming reveal or a mix that's still open. Each
// section picks what it gives, so a new figure on a page isn't sent to Claude
// until it's added here. Daily figures come last and newest first, so if an
// answer has to be cut, it loses the oldest days.

export const FIGURE_SECTIONS = ["overview", "retention", "mix", "notifications", "performance", "golden_records", "feedback_ratings"] as const;
export type FigureSection = (typeof FIGURE_SECTIONS)[number];

const day = (instant: number) => brisbaneDay(instant);
const round = (value: number | null) => (value === null ? null : Math.round(value * 100) / 100);
const newestFirst = <Row>(rows: readonly Row[]) => [...rows].reverse();

const SECTIONS: Record<FigureSection, (range: ActivityRange, as?: LoadAs) => Promise<string>> = {
  async overview(range, as) {
    const { totals, activity, weeklyPicks, latency, playbacks, spotifyOpens, suggestionFriends, gifComments, churn } = await loadOverview(range, as);
    const plays = new Map(playbacks.daily.map((row) => [row.day, row.plays]));
    const opens = new Map(spotifyOpens.daily.map((row) => [row.day, row.opens]));
    const gifs = new Map(gifComments.daily.map((row) => [row.day, row.gifComments]));
    const friends = new Map(suggestionFriends.daily.map((row) => [row.day, row]));
    return lines(
      `Accounts: ${totals.totalUsers}. New in the last 7 days: ${totals.newUsers7d} (the 7 before: ${totals.newUsersPrevious7d}), in the last 30: ${totals.newUsers30d}.`,
      `Churn at the ${day(churn.revealAt)} reveal: ${churn.everPicked} people have ever picked. ${churn.active} active, ${churn.atRisk} at risk (missed the last 2 reveals), ${churn.churned} churned (missed 3 or more; ${churn.churnedWeekAgo} a week earlier). ${churn.cameBack} came back, ${churn.watchers} churned but still opening Radia.`,
      `Preview plays this month so far: ${playbacks.thisMonth}, last month: ${playbacks.lastMonth}.`,
      `"Open in Spotify" taps this month so far: ${spotifyOpens.thisMonth}, last month: ${spotifyOpens.lastMonth}.`,
      `"People you might know", all time: ${suggestionFriends.totalRequests} requests, ${suggestionFriends.totalAccepted} accepted.`,
      `GIF comments in the last 7 days: ${gifComments.lastWeek}, all time: ${gifComments.total}.`,
      `Speed over the last 7 days: ${latency.overall} overall (${latency.actions.map((action) => `${action.kind}: ${action.rating}`).join(", ")}).`,
      "\nPicks per reveal (eligible: accounts that existed then):",
      asTable(newestFirst(weeklyPicks).map((week) => ({ reveal: day(week.revealAt), picked: week.picked, eligible: week.eligible }))),
      "\nPer day (accounts: how many existed at its end):",
      asTable(
        newestFirst(
          activity.map((row, index) => ({
            day: row.day,
            active_people: row.activeUsers,
            visits: row.visits,
            accounts: totals.running[index],
            preview_plays: plays.get(row.day) ?? 0,
            spotify_taps: opens.get(row.day) ?? 0,
            gif_comments: gifs.get(row.day) ?? 0,
            suggestion_requests: friends.get(row.day)?.requests ?? 0,
            suggestion_accepted: friends.get(row.day)?.accepted ?? 0,
          })),
        ),
      ),
    );
  },

  async retention(range, as) {
    const { pickedAgain, firstPicks, revealOpens, opensTrackedSince, cohorts } = await loadRetention(range, as);
    const weekly = (rows: typeof pickedAgain) => asTable(newestFirst(rows).map((row) => ({ reveal: day(row.revealAt), count: row.count, out_of: row.outOf })));
    return lines(
      "Of the people who picked the week before, those who picked again:",
      weekly(pickedAgain),
      "\nOf the accounts whose first reveal it was, those who picked:",
      weekly(firstPicks),
      `\nOf the people who picked, those who opened the reveal within 24 hours (${opensTrackedSince === null ? "not recorded yet" : `recorded since ${day(opensTrackedSince)}`}):`,
      weekly(revealOpens),
      "\nBy first reveal, whatever the period: accounts, and how many picked in their week 1, 2, 3…:",
      asTable(cohorts.map((row) => ({ first_reveal: day(row.firstRevealAt), accounts: row.accounts, picked_by_week: row.picked.join(" ") }))),
    );
  },

  async mix(range, as) {
    const from = firstDayOf(range, brisbaneDay(Date.now()));
    const closed = (await loadMixPrompts(as)).filter((mix) => Date.parse(mix.closesAt) <= Date.now() && (from === null || mix.opensOn >= from));
    return lines(
      "Midweek Mixes that have closed (one still open is left out). Blank means it wasn't recorded then.",
      asTable(
        newestFirst(closed).map((mix) => ({
          opened_on: mix.opensOn,
          prompt: mix.prompt,
          eligible: mix.eligible,
          people_who_opened: mix.opened,
          answers: mix.answers,
          answers_by_day: mix.answersByDay.join(" "),
          answers_in_final_6h: mix.answersFinal6h,
          views: mix.views,
          listens: mix.listens,
          comments: mix.comments,
          commenters: mix.commenters,
          spotify_taps: mix.spotifyOpens,
          avg_views_per_answer: round(mix.avgViewsPerAnswer),
          avg_reach_percent: round(mix.avgReachPercent),
        })),
      ),
    );
  },

  async notifications(_range, as) {
    const { people, confirmed, later, declined, noAnswer, lost, devices, switchedOff } = await loadNotificationStats(as);
    return lines(
      "As things stand now, whatever the period.",
      `Of ${people} people: ${confirmed} have notifications on, ${later} said maybe later, ${declined} said don't ask again, ${noAnswer} haven't answered (${lost} of those had them on, but no device is left).`,
      `Devices: ${devices.apple} Apple, ${devices.google} Google, ${devices.other} other.`,
      `Kinds switched off by people who have them on: ${Object.entries(switchedOff).map(([kind, count]) => `${kind} ${count}`).join(", ")}.`,
    );
  },

  async performance(range, as) {
    const { from, to, areas } = await loadPerformance(range === "30" ? 30 : 90, as);
    return lines(
      `From ${from} to ${to}, in milliseconds.${range === "all" ? " Timings are kept for 90 days, so this is all there is." : ""}`,
      asTable(
        areas.flatMap(({ area, targetMs, rating, key, server, extras, breakdown }) => [
          { what: area.title, target: targetMs, rating, ...key },
          ...(server ? [{ what: `${area.title}: the server's part`, ...server }] : []),
          ...extras.map(({ kind, figures }) => ({ what: kind, ...figures })),
          ...(breakdown ?? []).map(({ detail, ...figures }) => ({ what: `${area.title}: ${detail ?? "other"}`, ...figures })),
        ]),
      ),
      ...areas.flatMap(({ area, daily }) => [`\n${area.title} per day:`, asTable(newestFirst(daily))]),
    );
  },

  async golden_records(range, as) {
    const { weeks, daily, thisMonth, lastMonth } = await loadGoldenRecords(range, as);
    return lines(
      `Golden records given this month so far: ${thisMonth}, last month: ${lastMonth}.`,
      "\nPer reveal, people who gave one, out of those who could:",
      asTable(newestFirst(weeks).map((week) => ({ reveal: day(week.revealAt), gave: week.count, out_of: week.outOf }))),
      "\nPer day:",
      asTable(newestFirst(daily).map((row) => ({ day: row.day, golden_records: row.goldenRecords }))),
    );
  },

  // Straight from the summary, as the Feedback page's loader also reads what
  // people wrote.
  async feedback_ratings(_range, as) {
    const summary = await loadRow(await clientFor(as), "the feedback summary", "admin_feedback_summary", undefined as never);
    const rating = (average: number | null | undefined, count: number | undefined) => (count ? `${round(average ?? null)} from ${count} people` : "no answers yet");
    return lines(
      "Over every response, whatever the period. What people wrote isn't available here.",
      `Responses: ${summary?.responses ?? 0}.`,
      `Enjoyment (out of 5): ${rating(summary?.enjoyment_average, summary?.enjoyment_count)}.`,
      `Ease of use (out of 5): ${rating(summary?.ease_average, summary?.ease_count)}.`,
      `Would recommend (out of 10): ${rating(summary?.recommend_average, summary?.recommend_count)}.`,
    );
  },
};

const lines = (...parts: string[]) => parts.join("\n");

export const figuresFor = (section: FigureSection, range: ActivityRange, as?: LoadAs): Promise<string> => SECTIONS[section](range, as);
