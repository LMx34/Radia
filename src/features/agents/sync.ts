// Stub for /feature radia-agents-data: replaced by the implementation.
import "server-only";

export type SyncResult = { ok: true; saved: number; removed: number } | { ok: false };

export async function syncPullRequests(): Promise<SyncResult> {
  return { ok: false };
}
