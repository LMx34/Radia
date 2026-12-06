import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { MIN_SEARCH_LENGTH } from "@/features/pick/rules";
import { music } from "@/lib/music/service";
import { startServerTiming } from "@/features/analytics/server-timing";

// Song search for the picker, e.g. /api/search?q=mr%20brightside
// Logged-in people only. The music service (Spotify) is called from here, so
// the app's Spotify keys never reach the browser.
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Please log in again." }, { status: 401 });
  }

  const query = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);
  if (query.length < MIN_SEARCH_LENGTH) {
    return NextResponse.json({ tracks: [] });
  }

  const finished = startServerTiming("song-search-server");
  try {
    const tracks = await music.search(query);
    await finished(true);
    return NextResponse.json(
      { tracks },
      // The same search within five minutes is answered by the browser.
      { headers: { "Cache-Control": "private, max-age=300" } },
    );
  } catch (error) {
    console.error("Song search failed:", error);
    await finished(false);
    return NextResponse.json(
      { error: "Search isn’t working right now. Please try again." },
      { status: 502 },
    );
  }
}
