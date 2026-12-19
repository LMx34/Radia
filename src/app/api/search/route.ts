import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { MIN_SEARCH_LENGTH } from "@/features/pick/rules";
import { searchSongsFor, SpotifyNotConnectedError } from "@/features/spotify/lookups";

// Song search for the picker, e.g. /api/search?q=mr%20brightside
// Logged-in people only. Spotify is called from the server, only ever with
// the person's own Spotify connection (src/features/spotify/lookups.ts, which
// also records the timing), so no Spotify token ever reaches the browser.
// Someone not connected gets 403 with needsSpotify, and the picker asks them
// to connect.
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Please log in again." }, { status: 401 });
  }

  const query = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);
  if (query.length < MIN_SEARCH_LENGTH) {
    return NextResponse.json({ tracks: [] });
  }

  try {
    const tracks = await searchSongsFor(user.id, query);
    return NextResponse.json(
      { tracks },
      // The same search within five minutes is answered by the browser.
      { headers: { "Cache-Control": "private, max-age=300" } },
    );
  } catch (error) {
    if (error instanceof SpotifyNotConnectedError) {
      return NextResponse.json(
        { error: "Connect your Spotify to search for songs.", needsSpotify: true },
        { status: 403 },
      );
    }
    console.error("Song search failed:", error);
    return NextResponse.json(
      { error: "Search isn’t working right now. Please try again." },
      { status: 502 },
    );
  }
}
