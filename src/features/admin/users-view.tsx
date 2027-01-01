"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ZONE } from "./dates";
import { describePercent, NOTHING } from "./numbers";
import { CARD, FIELD } from "./ui";
import { filterUsers, sortUsers, type AdminUserRow, type UserFilters, type UserSortColumn } from "./users-table";

// The admin centre's Users table, built for a desktop screen: click a heading
// to sort by it (click again to reverse; most recently seen first to start
// with), and narrow it down with the filters
// above. Every heading and value is centred. The headings stay in view as
// the table scrolls, and so do the names as it scrolls sideways.

const NO_FILTERS: UserFilters = { query: "", signUpMethod: "all", activity: "any", picks: "any" };
const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: ZONE });
const DATE_TIME = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: ZONE,
});

// Scores are stored to one decimal place (0–100).
const SCORE = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const FIRST_REVEAL = { picked: "Picked", missed: "Missed" };
const METHOD_NAMES: Record<string, string> = { email: "Email", google: "Google" };

// One column of the table: what it sorts by, its heading, what it shows for a
// person, and when that's muted (nothing there, or nothing to measure yet).
type UserColumn = {
  key: UserSortColumn;
  heading: string;
  value: (user: AdminUserRow) => ReactNode;
  muted?: (user: AdminUserRow) => boolean;
};

// A plain count, muted at 0.
type CountKey = { [Key in UserSortColumn]: AdminUserRow[Key] extends number ? Key : never }[UserSortColumn];
const count = (key: CountKey, heading: string): UserColumn => ({ key, heading, value: (user) => user[key], muted: (user) => user[key] === 0 });

// A share of 0–100, as a whole number.
const share = (key: "pickRate" | "revealOpenRate", heading: string): UserColumn => ({
  key,
  heading,
  value: (user) => {
    const percent = user[key];
    return describePercent(percent === null ? null : Math.round(percent));
  },
  muted: (user) => !user[key],
});

// Every column after the name, in order. To add one, add it here.
const COLUMNS: UserColumn[] = [
  { key: "signUpMethod", heading: "Sign-up", value: (user) => METHOD_NAMES[user.signUpMethod] ?? user.signUpMethod },
  { key: "createdAt", heading: "Joined", value: (user) => DATE.format(Date.parse(user.createdAt)) },
  {
    key: "lastSeenAt",
    heading: "Last seen",
    value: (user) => (user.lastSeenAt ? DATE_TIME.format(Date.parse(user.lastSeenAt)) : <span className="text-admin-text-2">Never</span>),
  },
  { key: "activityScore", heading: "Activity score", value: (user) => SCORE.format(user.activityScore), muted: (user) => user.activityScore === 0 },
  count("visits7d", "Visits (7 days)"),
  count("visits30d", "Visits (30 days)"),
  count("friends", "Friends"),
  count("groups", "Groups"),
  count("picks", "Picks"),
  share("pickRate", "Pick rate"),
  {
    key: "lastFour",
    heading: "Last 4 reveals",
    value: ({ lastFour }) => (lastFour ? `${lastFour.picked}/${lastFour.reveals}` : NOTHING),
    muted: ({ lastFour }) => !lastFour?.picked,
  },
  { key: "streak", heading: "Streak", value: (user) => user.streak ?? NOTHING, muted: (user) => !user.streak },
  {
    key: "firstReveal",
    heading: "First reveal",
    value: ({ firstReveal }) => (firstReveal ? FIRST_REVEAL[firstReveal] : NOTHING),
    muted: ({ firstReveal }) => firstReveal !== "picked",
  },
  share("revealOpenRate", "Reveals opened"),
  count("likes", "Likes"),
  count("comments", "Comments"),
  count("goldenGiven", "Golden records given"),
  count("goldenReceived", "Golden records received"),
  count("playbacks", "Playbacks"),
  count("spotifyOpens", "Spotify opens"),
  count("mixAnswers", "Mix answers"),
  count("mixListens", "Mix previews"),
];

// The name stays in view, so it's drawn apart from the rest.
const HEADINGS: Pick<UserColumn, "key" | "heading">[] = [{ key: "name", heading: "Name" }, ...COLUMNS];

export function UsersView({ users }: { users: AdminUserRow[] }) {
  const [sort, setSort] = useState<{ column: UserSortColumn; direction: "asc" | "desc" }>({
    column: "lastSeenAt",
    direction: "desc",
  });
  const [filters, setFilters] = useState<UserFilters>(NO_FILTERS);
  const methods = useMemo(() => [...new Set(users.map((user) => user.signUpMethod))].sort(), [users]);
  const shown = useMemo(
    () => sortUsers(filterUsers(users, filters), sort.column, sort.direction),
    [users, filters, sort],
  );
  const filtering =
    filters.query.trim() !== "" || filters.signUpMethod !== "all" || filters.activity !== "any" || filters.picks !== "any";

  function sortBy(column: UserSortColumn) {
    setSort((current) =>
      current.column === column
        ? { column, direction: current.direction === "asc" ? "desc" : "asc" }
        : { column, direction: column === "name" ? "asc" : "desc" },
    );
  }

  const change = (changes: Partial<UserFilters>) => setFilters((current) => ({ ...current, ...changes }));
  const LABEL = "flex flex-col gap-1 text-xs font-semibold text-admin-text-2";

  return (
    <>
      <div className={`mb-4 flex flex-wrap items-end gap-3 ${CARD} p-3`}>
        <label className={`${LABEL} w-64`}>
          Name
          <input
            type="search"
            value={filters.query}
            onChange={(event) => change({ query: event.target.value })}
            placeholder="Search names"
            className={FIELD}
          />
        </label>
        <label className={`${LABEL} w-44`}>
          Sign-up
          <select value={filters.signUpMethod} onChange={(event) => change({ signUpMethod: event.target.value })} className={FIELD}>
            <option value="all">All</option>
            {methods.map((method) => (
              <option key={method} value={method}>{METHOD_NAMES[method] ?? method}</option>
            ))}
          </select>
        </label>
        <label className={`${LABEL} w-60`}>
          Activity
          <select
            value={filters.activity}
            onChange={(event) => change({ activity: event.target.value as UserFilters["activity"] })}
            className={FIELD}
          >
            <option value="any">Any</option>
            <option value="active-7d">Active in the last 7 days</option>
            <option value="inactive-30d">Inactive for 30 days</option>
          </select>
        </label>
        <label className={`${LABEL} w-44`}>
          Picks
          <select
            value={filters.picks}
            onChange={(event) => change({ picks: event.target.value as UserFilters["picks"] })}
            className={FIELD}
          >
            <option value="any">Any</option>
            <option value="has-picked">Has picked</option>
            <option value="never-picked">Never picked</option>
            <option value="slipping">Slipping</option>
          </select>
        </label>
        {filtering && (
          <button
            type="button"
            onClick={() => setFilters(NO_FILTERS)}
            className="min-h-10 rounded-md border border-admin-border px-3 text-sm font-semibold text-admin-accent hover:bg-admin-raised focus-visible:outline-2 focus-visible:outline-admin-accent"
          >
            Clear filters
          </button>
        )}
        <p className="ml-auto self-center text-sm text-admin-text-2" aria-live="polite">
          Showing <span className="font-semibold text-admin-text">{shown.length}</span> of {users.length}
        </p>
      </div>

      {shown.length === 0 ? (
        <p className={`${CARD} p-5 text-admin-text-2`}>No one matches these filters.</p>
      ) : (
        <div className={`max-h-[calc(100dvh-15rem)] min-h-80 overflow-auto ${CARD}`}>
          <table className="w-full min-w-[112rem] border-separate border-spacing-0 text-center text-sm tabular-nums">
            <thead>
              <tr>
                {HEADINGS.map(({ key, heading }) => {
                  const active = sort.column === key;
                  return (
                    <th
                      key={key}
                      scope="col"
                      aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}
                      className={`sticky top-0 border-b border-admin-axis bg-admin-raised p-0 text-xs font-semibold ${
                        key === "name" ? "left-0 z-20" : "z-10"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => sortBy(key)}
                        title={`Sort by ${heading.toLowerCase()}`}
                        className={`group flex min-h-11 w-full items-center justify-center gap-1.5 px-3 whitespace-nowrap focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-admin-accent ${
                          active ? "text-admin-text" : "text-admin-text-2 hover:text-admin-text"
                        }`}
                      >
                        {heading}
                        <span
                          aria-hidden="true"
                          className={`w-3 text-[11px] ${active ? "text-admin-accent" : "text-admin-axis group-hover:text-admin-text-2"}`}
                        >
                          {active ? (sort.direction === "asc" ? "▲" : "▼") : "⇅"}
                        </span>
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {shown.map((user) => (
                <tr key={user.id} className="group">
                  <th
                    scope="row"
                    className="sticky left-0 z-[5] border-t border-admin-border/60 bg-admin-card px-3 py-2.5 font-semibold whitespace-nowrap group-hover:bg-admin-raised"
                  >
                    {user.name}
                  </th>
                  {COLUMNS.map(({ key, value, muted }) => (
                    <td
                      key={key}
                      className={`border-t border-admin-border/60 px-3 py-2.5 whitespace-nowrap group-hover:bg-admin-raised ${
                        muted?.(user) ? "text-admin-text-2" : ""
                      }`}
                    >
                      {value(user)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
