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
  playbacks: number; // previews played, all time
  spotifyOpens: number; // "Open in Spotify" taps, all time
  mixAnswers: number; // Midweek Mix answers, all time
  mixListens: number; // mix answers whose preview they heard, all time
  // Stub for /feature users-retention-columns: replaced by the implementation.
  pickRate: number | null; // 0 to 100, not rounded
  lastFour: { picked: number; reveals: number } | null;
  streak: number | null;
  firstReveal: "picked" | "missed" | null;
  revealOpenRate: number | null; // 0 to 100, not rounded
  revealsSincePick: number | null; // used by the filter, not a column
};

export type UserSortColumn = Exclude<keyof AdminUserRow, "id" | "revealsSincePick">;

export type UserFilters = {
  query: string;
  signUpMethod: string; // "all" or a method
  activity: "any" | "active-7d" | "inactive-30d";
  // "slipping": stub for /feature users-retention-columns: replaced by the implementation.
  picks: "any" | "has-picked" | "never-picked" | "slipping";
};

const TEXT = new Intl.Collator("en-GB", { sensitivity: "base" });
const DATE_COLUMNS = new Set<UserSortColumn>(["createdAt", "lastSeenAt"]);

function compareColumn(a: AdminUserRow, b: AdminUserRow, column: UserSortColumn): number {
  const x = a[column];
  const y = b[column];
  if (typeof x === "number" && typeof y === "number") return x - y;
  if (DATE_COLUMNS.has(column)) return Date.parse(String(x)) - Date.parse(String(y));
  return TEXT.compare(String(x), String(y));
}

// A new array, sorted by the column. People never seen always come last;
// ties go to the newest account, then by id, whichever the direction.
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

// The rows matching every filter that's set.
export function filterUsers(rows: readonly AdminUserRow[], filters: UserFilters): AdminUserRow[] {
  const query = plain(filters.query.trim());
  return rows.filter(
    (row) =>
      (!query || plain(row.name).includes(query)) &&
      (filters.signUpMethod === "all" || row.signUpMethod === filters.signUpMethod) &&
      (filters.activity === "any" ||
        (filters.activity === "active-7d" ? row.visits7d > 0 : row.visits30d === 0)) &&
      (filters.picks === "any" || (filters.picks === "has-picked" ? row.picks > 0 : row.picks === 0)),
  );
}
