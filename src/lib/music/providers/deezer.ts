// Stub for /feature music-service: replaced by the implementation.
import type { MatchQuery } from "@/lib/music/matching";
import type { MusicSource } from "@/lib/music/service";

// Stub for /feature music-service: replaced by the implementation.
export async function findOnDeezer(
  query: MatchQuery & { isrc?: string | null },
): Promise<{ deezerId: string; deezerUrl: string; hasPreview: boolean } | null> {
  void query;
  return null;
}

// Stub for /feature music-service: replaced by the implementation.
export async function getFreshDeezerPreviewUrl(id: string): Promise<string | null> {
  void id;
  return null;
}

// Stub for /feature music-service: replaced by the implementation.
export const deezerSource: MusicSource = {
  name: "deezer",
  find: async () => null,
};
