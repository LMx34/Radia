"use server";

export type SpotifyStatus = {
  enabled: boolean;
  connected: boolean;
  spotifyName: string | null;
  dismissed: boolean;
};

// Stub for /feature spotify-connect: replaced by the implementation.
export async function getMySpotifyStatus(): Promise<SpotifyStatus> {
  return undefined as unknown as SpotifyStatus;
}

// Stub for /feature spotify-connect: replaced by the implementation.
export async function dismissSpotifyPrompt(): Promise<{ saved: boolean }> {
  return undefined as unknown as { saved: boolean };
}

// Stub for /feature spotify-connect: replaced by the implementation.
export async function disconnectSpotify(): Promise<{ disconnected: boolean }> {
  return undefined as unknown as { disconnected: boolean };
}
