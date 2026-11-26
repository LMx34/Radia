import type { NextRequest } from "next/server";
import { searchTracks, SpotifyError } from "@/lib/spotify";

// Stage 0 test: checks that Spotify search works with this app's keys.
// Open /api/spotify-test?q=song name while the app is running.
// It only works in development. The live site answers "Not found".
export async function GET(request: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return new Response("Not found", { status: 404 });
  }

  const query =
    request.nextUrl.searchParams.get("q")?.trim() || "Bohemian Rhapsody";

  try {
    const tracks = await searchTracks(query);
    return prettyJson({ ok: true, query, count: tracks.length, tracks });
  } catch (error) {
    if (!(error instanceof SpotifyError)) throw error;
    return prettyJson(
      {
        ok: false,
        query,
        error: error.message,
        spotifyStatus: error.status ?? null,
        details: error.details ?? null,
      },
      500,
    );
  }
}

function prettyJson(body: unknown, status = 200) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
