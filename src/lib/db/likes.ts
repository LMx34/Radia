// Stub for /feature db-layer: replaced by the implementation.
/* eslint-disable @typescript-eslint/no-unused-vars */
import type { Db, Row } from "./types";

export async function likePick(db: Db, pickId: string, userId: string): Promise<void> {}

export async function unlikePick(db: Db, pickId: string, userId: string): Promise<void> {}

export async function listLikes(db: Db, pickId: string): Promise<Row<"likes">[]> {
  return [];
}
