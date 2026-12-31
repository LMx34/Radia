"use client";

import { useMemo, useState, type ReactNode } from "react";
import { filterUsers, sortUsers, type AdminUserRow, type UserFilters, type UserSortColumn } from "./users-table";
import { FIELD } from "./ui";

// The admin centre's Users table, built for a desktop screen: click a heading
// to sort by it (click again to reverse; most recently seen first to start
// with), and narrow it down with the filters
// above. Every heading and value is centred. The headings stay in view as
// the table scrolls, and so do the names as it scrolls sideways.

const COLUMNS: { key: UserSortColumn; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "signUpMethod", label: "Sign-up" },
  { key: "createdAt", label: "Joined" },
  { key: "lastSeenAt", label: "Last seen" },
  { key: "activityScore", label: "Activity score" },
  { key: "visits7d", label: "Visits (7 days)" },
  { key: "visits30d", label: "Visits (30 days)" },
  { key: "friends", label: "Friends" },
  { key: "groups", label: "Groups" },
  { key: "picks", label: "Picks" },
  { key: "pickRate", label: "Pick rate" },
  { key: "lastFour", label: "Last 4 reveals" },
  { key: "streak", label: "Streak" },
  { key: "firstReveal", label: "First reveal" },
  { key: "revealOpenRate", label: "Reveals opened" },
  { key: "likes", label: "Likes" },
  { key: "comments", label: "Comments" },
  { key: "playbacks", label: "Playbacks" },
  { key: "spotifyOpens", label: "Spotify opens" },
  { key: "mixAnswers", label: "Mix answers" },
  { key: "mixListens", label: "Mix previews" },
];

// The plain counts, before and after the retention columns.
const COUNTS_BEFORE = ["visits7d", "visits30d", "friends", "groups", "picks"] as const;
const COUNTS_AFTER = ["likes", "comments", "playbacks", "spotifyOpens", "mixAnswers", "mixListens"] as const;

const NO_FILTERS: UserFilters = { query: "", signUpMethod: "all", activity: "any", picks: "any" };
const ZONE = "Australia/Brisbane";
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

// Shown when there's nothing to measure yet.
const NOTHING = "–";
const FIRST_REVEAL = { picked: "Picked", missed: "Missed" };
const percent = (share: number | null) => (share === null ? NOTHING : `${Math.round(share)}%`);

const METHOD_NAMES: Record<string, string> = { email: "Email", google: "Google" };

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
      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border border-admin-border bg-admin-card p-3">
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
        <p className="rounded-lg border border-admin-border bg-admin-card p-5 text-admin-text-2">No one matches these filters.</p>
      ) : (
        <div className="max-h-[calc(100dvh-15rem)] min-h-80 overflow-auto rounded-lg border border-admin-border bg-admin-card">
          <table className="w-full min-w-[112rem] border-separate border-spacing-0 text-center text-sm tabular-nums">
            <thead>
              <tr>
                {COLUMNS.map(({ key, label }) => {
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
                        title={`Sort by ${label.toLowerCase()}`}
                        className={`group flex min-h-11 w-full items-center justify-center gap-1.5 px-3 whitespace-nowrap focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-admin-accent ${
                          active ? "text-admin-text" : "text-admin-text-2 hover:text-admin-text"
                        }`}
                      >
                        {label}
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
                  <Cell>{METHOD_NAMES[user.signUpMethod] ?? user.signUpMethod}</Cell>
                  <Cell>{DATE.format(Date.parse(user.createdAt))}</Cell>
                  <Cell>
                    {user.lastSeenAt ? DATE_TIME.format(Date.parse(user.lastSeenAt)) : <span className="text-admin-text-2">Never</span>}
                  </Cell>
                  <Cell muted={user.activityScore === 0}>{SCORE.format(user.activityScore)}</Cell>
                  {COUNTS_BEFORE.map((key) => (
                    <Cell key={key} muted={user[key] === 0}>{user[key]}</Cell>
                  ))}
                  <Cell muted={!user.pickRate}>{percent(user.pickRate)}</Cell>
                  <Cell muted={!user.lastFour?.picked}>
                    {user.lastFour ? `${user.lastFour.picked}/${user.lastFour.reveals}` : NOTHING}
                  </Cell>
                  <Cell muted={!user.streak}>{user.streak ?? NOTHING}</Cell>
                  <Cell muted={user.firstReveal !== "picked"}>{user.firstReveal ? FIRST_REVEAL[user.firstReveal] : NOTHING}</Cell>
                  <Cell muted={!user.revealOpenRate}>{percent(user.revealOpenRate)}</Cell>
                  {COUNTS_AFTER.map((key) => (
                    <Cell key={key} muted={user[key] === 0}>{user[key]}</Cell>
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

function Cell({ muted = false, children }: { muted?: boolean; children: ReactNode }) {
  return (
    <td
      className={`border-t border-admin-border/60 px-3 py-2.5 whitespace-nowrap group-hover:bg-admin-raised ${
        muted ? "text-admin-text-2" : ""
      }`}
    >
      {children}
    </td>
  );
}
