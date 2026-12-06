// Stub for /feature admin-centre-overview-users: replaced by the implementation.
export type AdminUserRow = {
  id: string;
  name: string;
  signUpMethod: string;
  createdAt: string;
  lastSeenAt: string | null;
  visits7d: number;
  visits30d: number;
  friends: number;
  groups: number;
  picks: number;
  likes: number;
  comments: number;
};

export type UserSortColumn = Exclude<keyof AdminUserRow, "id">;

export type UserFilters = {
  query: string;
  signUpMethod: string; // "all" or a method
  activity: "any" | "active-7d" | "inactive-30d";
  picks: "any" | "has-picked" | "never-picked";
};

// Stub for /feature admin-centre-overview-users: replaced by the implementation.
export function sortUsers(
  rows: readonly AdminUserRow[],
  column: UserSortColumn,
  direction: "asc" | "desc",
): AdminUserRow[] {
  void rows;
  void column;
  void direction;
  return [];
}

// Stub for /feature admin-centre-overview-users: replaced by the implementation.
export function filterUsers(rows: readonly AdminUserRow[], filters: UserFilters): AdminUserRow[] {
  void rows;
  void filters;
  return [];
}
