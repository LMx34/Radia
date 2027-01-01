// The admin centre's Users table: one row per account, and the sorting and
// filtering its headers and filters use. Pure functions, so they run in the
// browser as you tap.

export type AdminUserRow = {
  id: string;
  name: string;
  signUpMethod: string; // "email", later "google"
  createdAt: string; // ISO
  lastSeenAt: string | null; // ISO, or null if never seen
  activityScore: number; // 0–100, from the daily refresh (last 28 days)
  visits7d: number;
  visits30d: number;
  friends: number;
  groups: number;
  picks: number; // revealed weeks only
  likes: number; // given
  comments: number; // written
  goldenGiven: number; // golden records, all time
  goldenReceived: number;
  playbacks: number; // previews played, all time
  spotifyOpens: number; // "Open in Spotify" taps, all time
  mixAnswers: number; // Midweek Mix answers, all time
  mixListens: number; // mix answers whose preview they heard, all time
  // Retention, over the revealed reveals since they joined. Null when there's
  // nothing to measure yet.
  pickRate: number | null; // % of them they picked for (0–100, not rounded)
  lastFour: { picked: number; reveals: number } | null; // of the latest 4
  streak: number | null; // revealed weeks in a row, back from the latest
  firstReveal: "picked" | "missed" | null;
  revealOpenRate: number | null; // % of their tracked picks' reveals opened within 24 hours (0–100, not rounded)
  revealsSincePick: number | null; // 0 is the latest reveal, null if never; for the filter, not a column
};

export type UserSortColumn = Exclude<keyof AdminUserRow, "id" | "revealsSincePick">;

export type UserFilters = {
  query: string;
  signUpMethod: string; // "all" or a method
  activity: "any" | "active-7d" | "inactive-30d";
  // "slipping": picked before, but missed both of the last two reveals.
  picks: "any" | "has-picked" | "never-picked" | "slipping";
};

const TEXT = new Intl.Collator("en-GB", { sensitivity: "base" });
const DATE_COLUMNS = new Set<UserSortColumn>(["createdAt", "lastSeenAt"]);

// What a column sorts by: its value, or the share for "3/4".
function sortValue(row: AdminUserRow, column: UserSortColumn): string | number | null {
  if (column === "lastFour") return row.lastFour && row.lastFour.picked / row.lastFour.reveals;
  return row[column];
}

function compareColumn(a: AdminUserRow, b: AdminUserRow, column: UserSortColumn): number {
  const x = sortValue(a, column);
  const y = sortValue(b, column);
  if (typeof x === "number" && typeof y === "number") return x - y;
  if (DATE_COLUMNS.has(column)) return Date.parse(String(x)) - Date.parse(String(y));
  return TEXT.compare(String(x), String(y));
}

// A new array, sorted by the column. People with nothing in it (never seen,
// or nothing to measure yet) always come last; ties go to the newest account, then by id, whichever the direction.
export function sortUsers(rows: readonly AdminUserRow[], column: UserSortColumn, direction: "asc" | "desc"): AdminUserRow[] {
  const sign = direction === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const aMissing = a[column] === null;
    const bMissing = b[column] === null;
    if (aMissing !== bMissing) return aMissing ? 1 : -1;
    const byColumn = aMissing ? 0 : compareColumn(a, b, column) * sign;
    if (byColumn !== 0) return byColumn;
    const byJoined = Date.parse(b.createdAt) - Date.parse(a.createdAt);
    if (byJoined !== 0) return byJoined;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

// Lower case without accents, so "zoe" finds "Zoë".
function plain(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function matchesPicks(row: AdminUserRow, picks: UserFilters["picks"]): boolean {
  switch (picks) {
    case "any":
      return true;
    case "has-picked":
      return row.picks > 0;
    case "never-picked":
      return row.picks === 0;
    case "slipping":
      return row.revealsSincePick !== null && row.revealsSincePick >= 2;
  }
}

// The rows matching every filter that's set.
export function filterUsers(rows: readonly AdminUserRow[], filters: UserFilters): AdminUserRow[] {
  const query = plain(filters.query.trim());
  return rows.filter(
    (row) =>
      (!query || plain(row.name).includes(query)) &&
      (filters.signUpMethod === "all" || row.signUpMethod === filters.signUpMethod) &&
      (filters.activity === "any" ||
        (filters.activity === "active-7d" ? row.visits7d > 0 : row.visits30d === 0)) &&
      matchesPicks(row, filters.picks),
  );
}
