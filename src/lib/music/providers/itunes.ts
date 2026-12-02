// Stub for /feature music-service: replaced by the implementation.
import type { MatchQuery } from "@/lib/music/matching";
import type { MusicSource } from "@/lib/music/service";

// Stub for /feature music-service: replaced by the implementation.
export async function findOnItunes(
  query: MatchQuery,
): Promise<{ previewUrl: string | null; appleMusicUrl: string | null } | null> {
  void query;
  return null;
}

// Stub for /feature music-service: replaced by the implementation.
export const itunesSource: MusicSource = {
  name: "itunes",
  find: async () => null,
};
