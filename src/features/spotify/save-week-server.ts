import "server-only";

// Stub for /feature spotify-save-week: replaced by the implementation.
// Saving the latest revealed week to the person's own Spotify, on the server.

export type WeekTarget = { kind: "feed" } | { kind: "group"; groupId: string };

export type WeekSaveStatus =
  | { kind: "hidden" }
  | { kind: "reconnect" }
  | { kind: "ready"; revealAt: string; saved: { url: string } | null };

export type WeekSaveOutcome =
  | { kind: "hidden" }
  | { kind: "reconnect" }
  | { kind: "stale" }
  | { kind: "empty" }
  | { kind: "ok"; url: string; created: boolean }
  | { kind: "expired" }
  | { kind: "failed" };

export async function getWeekSaveStatus(userId: string, target: WeekTarget): Promise<WeekSaveStatus> {
  void userId;
  void target;
  return undefined as unknown as WeekSaveStatus;
}

export async function saveWeekFor(userId: string, target: WeekTarget, revealAt: string): Promise<WeekSaveOutcome> {
  void userId;
  void target;
  void revealAt;
  return undefined as unknown as WeekSaveOutcome;
}
