import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { MIN_SEARCH_LENGTH } from "@/features/pick/rules";
import { searchSongsFor } from "@/features/spotify/lookups";

// Song search for the picker, e.g. /api/search?q=mr%20brightside
// Logged-in people only. Spotify is called from the server, with the person's
// own connection when they have one, otherwise Radia's keys
// (src/features/spotify/lookups.ts, which also records the timing), so no
// Spotify token ever reaches the browser.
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
    console.error("Song search failed:", error);
    return NextResponse.json(
      { error: "Search isn’t working right now. Please try again." },
      { status: 502 },
    );
  }
}
