// Stub for /feature db-layer: replaced by the implementation.
/* eslint-disable @typescript-eslint/no-unused-vars */
import type { Db, Row, Update } from "./types";

export async function getProfile(db: Db, id: string): Promise<Row<"profiles"> | null> {
  return null;
}

export async function updateProfile(db: Db, id: string, changes: Update<"profiles">): Promise<void> {}
