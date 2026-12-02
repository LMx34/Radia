// The data layer for groups: one group by id, the groups a person is in and
// a group's member ids.
import { describe, expect, it } from "vitest";
import { getGroup, listGroupMemberIds, listGroupsOf } from "@/lib/db/groups";
import type { FakeSupabase } from "../../support/fake-supabase";
import { expectDbError, DB_ERROR, filtersOn, newDb } from "./helpers";

const USER = "3f2b6c1e-8a4d-4f0e-9b7a-2c5d1e9f0a12";
const OTHER = "bbbbbbbb-0000-4000-8000-000000000002";
const GROUP_A = "aaaaaaaa-1111-4000-8000-000000000001";
const GROUP_B = "aaaaaaaa-2222-4000-8000-000000000002";

function group(id: string, name: string) {
  return {
    id,
    name,
    colour: "#a78bfa",
    created_by: USER,
    invite_code: "K7MP3QXR",
    created_at: "2026-11-26T00:00:00.000Z",
  };
}

// Whether the person's memberships were looked up through group_members:
// either a query on group_members filtered by user_id, or a query on groups
// filtered through its group_members relation.
function filteredByMember(fake: FakeSupabase, userId: string) {
  return (
    filtersOn(fake, "table:group_members").user_id === userId ||
    filtersOn(fake, "table:groups")["group_members.user_id"] === userId
  );
}

describe("getGroup", () => {
  it("reads one group by id", async () => {
    const { fake, db } = newDb();
    fake.answer("table:groups", { data: group(GROUP_A, "Radia Demo") });

    expect(await getGroup(db, GROUP_A)).toEqual(group(GROUP_A, "Radia Demo"));
    expect(filtersOn(fake, "table:groups")).toEqual({ id: GROUP_A });
  });

  it("returns null when there's no such group", async () => {
    const { fake, db } = newDb();

    expect(await getGroup(db, GROUP_A)).toBeNull();
    expect(filtersOn(fake, "table:groups")).toEqual({ id: GROUP_A });
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer("table:groups", { error: DB_ERROR });

    await expectDbError(getGroup(db, GROUP_A));
  });
});

describe("listGroupsOf", () => {
  it("lists the groups the person is a member of, through group_members", async () => {
    const { fake, db } = newDb();
    const groups = [group(GROUP_A, "Radia Demo"), group(GROUP_B, "Housemates")];
    // Answered both ways, so either a join from group_members or a second
    // query on groups finds the same two groups.
    fake.answer("table:group_members", {
      data: [
        { group_id: GROUP_A, user_id: USER, joined_at: "2026-11-26T00:00:00.000Z", groups: groups[0] },
        { group_id: GROUP_B, user_id: USER, joined_at: "2026-11-27T00:00:00.000Z", groups: groups[1] },
      ],
    });
    fake.answer("table:groups", { data: groups });

    expect(await listGroupsOf(db, USER)).toEqual(groups);
    expect(filteredByMember(fake, USER)).toBe(true);
  });

  it("returns an empty list when the person is in no groups", async () => {
    const { fake, db } = newDb();
    fake.answer("table:group_members", { data: null });
    fake.answer("table:groups", { data: null });

    expect(await listGroupsOf(db, USER)).toEqual([]);
    expect(filteredByMember(fake, USER)).toBe(true);
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer("table:group_members", { error: DB_ERROR });
    fake.answer("table:groups", { error: DB_ERROR });

    await expectDbError(listGroupsOf(db, USER));
  });
});

describe("listGroupMemberIds", () => {
  it("gives the user ids of the group's members", async () => {
    const { fake, db } = newDb();
    fake.answer("table:group_members", {
      data: [
        { group_id: GROUP_A, user_id: USER, joined_at: "2026-11-26T00:00:00.000Z" },
        { group_id: GROUP_A, user_id: OTHER, joined_at: "2026-11-27T00:00:00.000Z" },
      ],
    });

    expect(await listGroupMemberIds(db, GROUP_A)).toEqual([USER, OTHER]);
    expect(filtersOn(fake, "table:group_members")).toEqual({ group_id: GROUP_A });
  });

  it("returns an empty list when the database gives no data", async () => {
    const { fake, db } = newDb();
    fake.answer("table:group_members", { data: null });

    expect(await listGroupMemberIds(db, GROUP_A)).toEqual([]);
    expect(filtersOn(fake, "table:group_members")).toEqual({ group_id: GROUP_A });
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer("table:group_members", { error: DB_ERROR });

    await expectDbError(listGroupMemberIds(db, GROUP_A));
  });
});
