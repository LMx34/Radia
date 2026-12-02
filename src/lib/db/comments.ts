// Stub for /feature db-layer: replaced by the implementation.
/* eslint-disable @typescript-eslint/no-unused-vars */
import type { Db, Row } from "./types";

export async function listComments(db: Db, pickId: string): Promise<Row<"comments">[]> {
  return [];
}

export async function addComment(
  db: Db,
  comment: { pickId: string; userId: string; body: string },
): Promise<void> {}

export async function deleteComment(db: Db, id: string): Promise<void> {}
