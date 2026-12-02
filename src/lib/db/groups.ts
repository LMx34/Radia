// Stub for /feature db-layer: replaced by the implementation.
/* eslint-disable @typescript-eslint/no-unused-vars */
import type { Db, Row } from "./types";

export async function getGroup(db: Db, id: string): Promise<Row<"groups"> | null> {
  return null;
}

export async function listGroupsOf(db: Db, userId: string): Promise<Row<"groups">[]> {
  return [];
}

export async function listGroupMemberIds(db: Db, groupId: string): Promise<string[]> {
  return [];
}
