// Stub for /feature db-layer: replaced by the implementation.
/* eslint-disable @typescript-eslint/no-unused-vars */
import type { Db, Row } from "./types";

export async function getPick(db: Db, id: string): Promise<Row<"picks"> | null> {
  return null;
}

export async function getPickFor(db: Db, userId: string, revealAt: Date | string): Promise<Row<"picks"> | null> {
  return null;
}

export async function listPicksForReveal(db: Db, revealAt: Date | string): Promise<Row<"picks">[]> {
  return [];
}

export async function listPicksByUser(db: Db, userId: string): Promise<Row<"picks">[]> {
  return [];
}
