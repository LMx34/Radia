import type { SpotifyOAuthSettings } from "@/features/spotify/config";

export type CallbackResult = { kind: "code"; code: string } | { kind: "denied" } | { kind: "invalid" };

// Stub for /feature spotify-connect: replaced by the implementation.
export function authoriseUrl(settings: SpotifyOAuthSettings, state: string): string {
  void settings;
  void state;
  return "";
}

// Stub for /feature spotify-connect: replaced by the implementation.
export function readCallback(
  params: URLSearchParams,
  expectedState: string | null | undefined,
): CallbackResult {
  void params;
  void expectedState;
  return undefined as unknown as CallbackResult;
}

// Stub for /feature spotify-connect: replaced by the implementation.
export function safeNext(next: string | null | undefined): string {
  void next;
  return "";
}
