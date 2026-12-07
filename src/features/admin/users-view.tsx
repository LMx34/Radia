"use client";

import { useMemo, useState } from "react";
import { INPUT_CLASS } from "@/components/form-parts";
import { SECONDARY_BUTTON } from "@/components/buttons";
import { filterUsers, sortUsers, type AdminUserRow, type UserFilters, type UserSortColumn } from "./users-table";

// The admin centre's Users table: tap a header to sort by it (tap again to
// reverse), and narrow it down with the filters above.

const COLUMNS: { key: UserSortColumn; label: string; numeric?: boolean }[] = [
  { key: "name", label: "Name" },
  { key: "signUpMethod", label: "Sign-up" },
  { key: "createdAt", label: "Joined" },
  { key: "lastSeenAt", label: "Last seen" },
  { key: "visits7d", label: "Visits (7 days)", numeric: true },
  { key: "visits30d", label: "Visits (30 days)", numeric: true },
  { key: "friends", label: "Friends", numeric: true },
  { key: "groups", label: "Groups", numeric: true },
  { key: "picks", label: "Picks", numeric: true },
  { key: "likes", label: "Likes", numeric: true },
  { key: "comments", label: "Comments", numeric: true },
  { key: "playbacks", label: "Playbacks", numeric: true },
];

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

const METHOD_NAMES: Record<string, string> = { email: "Email", google: "Google" };

export function UsersView({ users }: { users: AdminUserRow[] }) {
  const [sort, setSort] = useState<{ column: UserSortColumn; direction: "asc" | "desc" }>({
    column: "createdAt",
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
  const SELECT = `${INPUT_CLASS} min-h-11`;

  return (
    <>
      <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-1 text-sm text-text-muted">
          Name
          <input
            type="search"
            value={filters.query}
            onChange={(event) => change({ query: event.target.value })}
            placeholder="Search names"
            className={INPUT_CLASS}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm text-text-muted">
          Sign-up
          <select value={filters.signUpMethod} onChange={(event) => change({ signUpMethod: event.target.value })} className={SELECT}>
            <option value="all">All</option>
            {methods.map((method) => (
              <option key={method} value={method}>{METHOD_NAMES[method] ?? method}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm text-text-muted">
          Activity
          <select
            value={filters.activity}
            onChange={(event) => change({ activity: event.target.value as UserFilters["activity"] })}
            className={SELECT}
          >
            <option value="any">Any</option>
            <option value="active-7d">Active in the last 7 days</option>
            <option value="inactive-30d">Inactive for 30 days</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm text-text-muted">
          Picks
          <select
            value={filters.picks}
            onChange={(event) => change({ picks: event.target.value as UserFilters["picks"] })}
            className={SELECT}
          >
            <option value="any">Any</option>
            <option value="has-picked">Has picked</option>
            <option value="never-picked">Never picked</option>
          </select>
        </label>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-text-muted" aria-live="polite">
          Showing {shown.length} of {users.length}
        </p>
        {filtering && (
          <button type="button" onClick={() => setFilters(NO_FILTERS)} className={SECONDARY_BUTTON}>
            Clear filters
          </button>
        )}
      </div>

      {shown.length === 0 ? (
        <p className="rounded-[18px] border border-line bg-surface p-5 text-text-muted">No one matches these filters.</p>
      ) : (
        <div className="overflow-x-auto rounded-[18px] border border-line bg-surface">
          <table className="w-full min-w-[65rem] text-left text-sm tabular-nums">
            <thead className="text-text-muted">
              <tr>
                {COLUMNS.map(({ key, label, numeric }) => {
                  const active = sort.column === key;
                  return (
                    <th
                      key={key}
                      scope="col"
                      aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}
                      className={`border-b border-line bg-surface p-0 font-medium ${key === "name" ? "sticky left-0 z-10" : ""}`}
                    >
                      <button
                        type="button"
                        onClick={() => sortBy(key)}
                        className={`flex min-h-11 w-full items-center gap-1 px-3 whitespace-nowrap focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-lilac ${
                          numeric ? "justify-end" : ""
                        } ${active ? "text-lilac" : "hover:text-text"}`}
                      >
                        {label}
                        <span aria-hidden="true" className="w-3">{active ? (sort.direction === "asc" ? "↑" : "↓") : ""}</span>
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {shown.map((user) => (
                <tr key={user.id} className="border-t border-divider">
                  <th scope="row" className="sticky left-0 bg-surface px-3 py-2 font-medium whitespace-nowrap">{user.name}</th>
                  <td className="px-3 py-2">{METHOD_NAMES[user.signUpMethod] ?? user.signUpMethod}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{DATE.format(Date.parse(user.createdAt))}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {user.lastSeenAt ? DATE_TIME.format(Date.parse(user.lastSeenAt)) : <span className="text-text-muted">Never</span>}
                  </td>
                  {(["visits7d", "visits30d", "friends", "groups", "picks", "likes", "comments", "playbacks"] as const).map((key) => (
                    <td key={key} className="px-3 py-2 text-right">{user[key]}</td>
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
