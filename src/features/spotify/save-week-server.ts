import "server-only";
import type { WeekSong } from "@/features/spotify/save-week";

// Saving the latest revealed week as a new playlist in the person's own
// Spotify, from the Feed or a group's page.
//
// Stub for /feature spotify-playlist-builder: replaced by the implementation.
// (The earlier "one playlist per week, replaced" version is in Git history.)

export type WeekTarget = { kind: "feed" } | { kind: "group"; groupId: string };

export type WeekSaveStatus =
  | { kind: "hidden" }
  | { kind: "reconnect" }
  | { kind: "ready"; revealAt: string; defaultName: string; songs: WeekSong[]; canUploadCover: boolean };

export type WeekSaveRequest = { revealAt: string; name: string; isPublic: boolean; trackIds: string[]; cover: string | null };

export type WeekSaveOutcome =
  | { kind: "hidden" }
  | { kind: "reconnect" }
  | { kind: "stale" }
  | { kind: "empty" }
  | { kind: "bad-name" }
  | { kind: "bad-cover" }
  | { kind: "ok"; url: string; coverFailed: boolean }
  | { kind: "expired" }
  | { kind: "failed" };

// Stub for /feature spotify-playlist-builder: replaced by the implementation.
export async function getWeekSaveStatus(userId: string, target: WeekTarget): Promise<WeekSaveStatus> {
  void userId;
  void target;
  return undefined as unknown as WeekSaveStatus;
}

// Stub for /feature spotify-playlist-builder: replaced by the implementation.
export async function saveWeekFor(userId: string, target: WeekTarget, request: WeekSaveRequest): Promise<WeekSaveOutcome> {
  void userId;
  void target;
  void request;
  return undefined as unknown as WeekSaveOutcome;
}
