// The Users page's table (src/features/admin/users-table.ts): sortUsers and
// filterUsers, which the page uses for its sortable headers and its filters.
import { describe, expect, it } from "vitest";
import {
  filterUsers,
  sortUsers,
  type AdminUserRow,
  type UserFilters,
} from "@/features/admin/users-table";

let nextId = 0;
const person = (changes: Partial<AdminUserRow> = {}): AdminUserRow => {
  nextId += 1;
  return {
    id: `00000000-0000-4000-8000-${String(nextId).padStart(12, "0")}`,
    name: `Person ${nextId}`,
    signUpMethod: "email",
    createdAt: "2026-12-01T00:00:00.000Z",
    lastSeenAt: "2026-12-05T00:00:00.000Z",
    activityScore: 0,
    visits7d: 1,
    visits30d: 1,
    friends: 0,
    groups: 0,
    picks: 0,
    likes: 0,
    comments: 0,
    goldenGiven: 0,
    goldenReceived: 0,
    playbacks: 0,
    spotifyOpens: 0,
    mixAnswers: 0,
    mixListens: 0,
    pickRate: null,
    lastFour: null,
    streak: null,
    firstReveal: null,
    revealOpenRate: null,
    revealsSincePick: null,
    ...changes,
  };
};
const names = (rows: AdminUserRow[]) => rows.map((row) => row.name);
const sortedNames = (rows: AdminUserRow[]) => names(rows).sort();

describe("sortUsers", () => {
  it("sorts by when people joined, newest first or oldest first", () => {
    const rows = [
      person({ name: "Middle", createdAt: "2026-11-30T00:00:00.000Z" }),
      person({ name: "Oldest", createdAt: "2026-11-26T03:00:00.000Z" }),
      person({ name: "Newest", createdAt: "2026-12-06T01:00:00.000Z" }),
    ];
    expect(names(sortUsers(rows, "createdAt", "desc"))).toEqual(["Newest", "Middle", "Oldest"]);
    expect(names(sortUsers(rows, "createdAt", "asc"))).toEqual(["Oldest", "Middle", "Newest"]);
  });

  it("sorts names A to Z ignoring case and accents, and Z to A the other way", () => {
    const rows = [
      person({ name: "Zoe" }),
      person({ name: "éva" }),
      person({ name: "adam" }),
      person({ name: "Émile" }),
      person({ name: "Ben" }),
    ];
    expect(names(sortUsers(rows, "name", "asc"))).toEqual(["adam", "Ben", "Émile", "éva", "Zoe"]);
    expect(names(sortUsers(rows, "name", "desc"))).toEqual(["Zoe", "éva", "Émile", "Ben", "adam"]);
  });

  it("sorts number columns largest first or smallest first", () => {
    const rows = [
      person({ name: "Two", visits7d: 2, picks: 9 }),
      person({ name: "Ten", visits7d: 10, picks: 1 }),
      person({ name: "Zero", visits7d: 0, picks: 5 }),
    ];
    expect(names(sortUsers(rows, "visits7d", "desc"))).toEqual(["Ten", "Two", "Zero"]);
    expect(names(sortUsers(rows, "visits7d", "asc"))).toEqual(["Zero", "Two", "Ten"]);
    expect(names(sortUsers(rows, "picks", "desc"))).toEqual(["Two", "Zero", "Ten"]);
  });

  it("can sort by every other column too", () => {
    const low = person({
      name: "Low",
      signUpMethod: "email",
      createdAt: "2026-11-27T00:00:00.000Z",
      lastSeenAt: "2026-11-28T00:00:00.000Z",
      activityScore: 3.5,
      visits7d: 1,
      visits30d: 1,
      friends: 1,
      groups: 1,
      picks: 1,
      likes: 1,
      comments: 1,
      goldenGiven: 1,
      goldenReceived: 1,
      playbacks: 1,
      spotifyOpens: 1,
    });
    const high = person({
      name: "High",
      signUpMethod: "google",
      createdAt: "2026-11-26T00:00:00.000Z",
      lastSeenAt: "2026-12-06T00:00:00.000Z",
      activityScore: 71.2,
      visits7d: 3,
      visits30d: 30,
      friends: 12,
      groups: 3,
      picks: 4,
      likes: 25,
      comments: 8,
      goldenGiven: 5,
      goldenReceived: 9,
      playbacks: 40,
      spotifyOpens: 17,
    });
    for (const column of ["signUpMethod", "lastSeenAt", "activityScore", "visits30d", "friends", "groups", "likes", "comments", "goldenGiven", "goldenReceived", "playbacks", "spotifyOpens"] as const) {
      expect(names(sortUsers([low, high], column, "desc")), column).toEqual(["High", "Low"]);
      expect(names(sortUsers([high, low], column, "asc")), column).toEqual(["Low", "High"]);
    }
  });

  it("always puts people never seen last, in either direction", () => {
    const rows = [
      person({ name: "Never A", lastSeenAt: null }),
      person({ name: "Earlier", lastSeenAt: "2026-12-01T10:00:00.000Z" }),
      person({ name: "Never B", lastSeenAt: null, createdAt: "2026-11-20T00:00:00.000Z" }),
      person({ name: "Later", lastSeenAt: "2026-12-06T02:00:00.000Z" }),
    ];
    const desc = names(sortUsers(rows, "lastSeenAt", "desc"));
    const asc = names(sortUsers(rows, "lastSeenAt", "asc"));
    expect(desc.slice(0, 2)).toEqual(["Later", "Earlier"]);
    expect(asc.slice(0, 2)).toEqual(["Earlier", "Later"]);
    expect([...desc.slice(2)].sort()).toEqual(["Never A", "Never B"]);
    expect([...asc.slice(2)].sort()).toEqual(["Never A", "Never B"]);
  });

  it("breaks ties with the newest account first, then by id", () => {
    const sameDay = "2026-12-02T00:00:00.000Z";
    const rows = [
      person({ id: "cccccccc-0000-4000-8000-000000000000", name: "C", picks: 3, createdAt: sameDay }),
      person({ id: "aaaaaaaa-0000-4000-8000-000000000000", name: "Old", picks: 3, createdAt: "2026-11-27T00:00:00.000Z" }),
      person({ id: "bbbbbbbb-0000-4000-8000-000000000000", name: "B", picks: 3, createdAt: sameDay }),
      person({ id: "dddddddd-0000-4000-8000-000000000000", name: "New", picks: 3, createdAt: "2026-12-05T00:00:00.000Z" }),
    ];
    expect(names(sortUsers(rows, "picks", "desc"))).toEqual(["New", "B", "C", "Old"]);
    expect(names(sortUsers(rows, "picks", "asc"))).toEqual(["New", "B", "C", "Old"]);
  });

  it("treats names that differ only in case or accents as a tie", () => {
    const rows = [
      person({ name: "Eva", createdAt: "2026-11-28T00:00:00.000Z" }),
      person({ name: "éva", createdAt: "2026-12-04T00:00:00.000Z" }),
    ];
    expect(names(sortUsers(rows, "name", "asc"))).toEqual(["éva", "Eva"]);
    expect(names(sortUsers(rows, "name", "desc"))).toEqual(["éva", "Eva"]);
  });

  it("gives a new array and never changes the one it was given", () => {
    const rows = [person({ name: "Bea" }), person({ name: "Al" })];
    const before = structuredClone(rows);
    const sorted = sortUsers(rows, "name", "asc");
    expect(names(sorted)).toEqual(["Al", "Bea"]);
    expect(sorted).not.toBe(rows);
    expect(rows).toEqual(before);
    expect(sortUsers([], "createdAt", "desc")).toEqual([]);
  });
});

const NO_FILTERS: UserFilters = { query: "", signUpMethod: "all", activity: "any", picks: "any" };

describe("filterUsers", () => {
  const zoe = person({ name: "Zoë Hart", signUpMethod: "email", visits7d: 3, visits30d: 9, picks: 2 });
  const ben = person({ name: "Ben Balth", signUpMethod: "google", visits7d: 0, visits30d: 4, picks: 0 });
  const chloe = person({ name: "Chloé", signUpMethod: "email", visits7d: 0, visits30d: 0, picks: 5 });
  const sidd = person({ name: "Sidd", signUpMethod: "google", visits7d: 1, visits30d: 1, picks: 1 });
  const everyone = [zoe, ben, chloe, sidd];
  const filter = (changes: Partial<UserFilters>) => sortedNames(filterUsers(everyone, { ...NO_FILTERS, ...changes }));

  it("shows everyone when no filter is set", () => {
    expect(filter({})).toEqual(sortedNames(everyone));
  });

  it("searches names ignoring case, accents and spaces around the search, anywhere in the name", () => {
    expect(filter({ query: "  zoe " })).toEqual(["Zoë Hart"]);
    expect(filter({ query: "LOE" })).toEqual(["Chloé"]);
    expect(filter({ query: "balt" })).toEqual(["Ben Balth"]);
    expect(filter({ query: "HART" })).toEqual(["Zoë Hart"]);
  });

  it("treats a search of only spaces as empty, matching everyone", () => {
    expect(filter({ query: "   " })).toEqual(sortedNames(everyone));
  });

  it("filters by sign-up method", () => {
    expect(filter({ signUpMethod: "google" })).toEqual(["Ben Balth", "Sidd"]);
    expect(filter({ signUpMethod: "email" })).toEqual(["Chloé", "Zoë Hart"]);
    expect(filter({ signUpMethod: "all" })).toEqual(sortedNames(everyone));
  });

  it("filters to people active in the last 7 days", () => {
    expect(filter({ activity: "active-7d" })).toEqual(["Sidd", "Zoë Hart"]);
  });

  it("filters to people inactive for 30 days", () => {
    expect(filter({ activity: "inactive-30d" })).toEqual(["Chloé"]);
  });

  it("filters by whether people have picked", () => {
    expect(filter({ picks: "has-picked" })).toEqual(["Chloé", "Sidd", "Zoë Hart"]);
    expect(filter({ picks: "never-picked" })).toEqual(["Ben Balth"]);
  });

  it("applies every filter together", () => {
    expect(filter({ signUpMethod: "google", picks: "has-picked" })).toEqual(["Sidd"]);
    expect(filter({ signUpMethod: "email", activity: "active-7d", picks: "has-picked", query: "z" })).toEqual(["Zoë Hart"]);
    expect(filter({ signUpMethod: "email", activity: "inactive-30d", picks: "has-picked", query: "chlo" })).toEqual(["Chloé"]);
  });

  it("gives nobody when nobody matches", () => {
    expect(filter({ query: "sid" })).toEqual(["Sidd"]);
    expect(filter({ query: "nobody here" })).toEqual([]);
    expect(filter({ signUpMethod: "google", activity: "inactive-30d" })).toEqual([]);
  });

  it("never changes the list it was given", () => {
    const rows = [...everyone];
    const before = structuredClone(rows);
    expect(sortedNames(filterUsers(rows, { ...NO_FILTERS, picks: "never-picked" }))).toEqual(["Ben Balth"]);
    expect(rows).toEqual(before);
  });
});
