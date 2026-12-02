import { many, one } from "./errors";
import type { Db, Row } from "./types";

export async function getGroup(db: Db, id: string): Promise<Row<"groups"> | null> {
  return one("Loading a group", await db.from("groups").select("*").eq("id", id).maybeSingle());
}

// The groups a person is a member of.
export async function listGroupsOf(db: Db, userId: string): Promise<Row<"groups">[]> {
  const rows = many("Loading groups", await db.from("group_members").select("groups(*)").eq("user_id", userId));
  return rows.flatMap((row) => (row.groups ? [row.groups] : []));
}

export async function listGroupMemberIds(db: Db, groupId: string): Promise<string[]> {
  const rows = many(
    "Loading group members",
    await db.from("group_members").select("user_id").eq("group_id", groupId),
  );
  return rows.map((row) => row.user_id);
}
