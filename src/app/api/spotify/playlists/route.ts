import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { getPlaylistsFor } from "@/features/spotify/listening-server";
import { offsetParam, PLAYLISTS_FAILED } from "@/features/spotify/listening-routes";

// GET /api/spotify/playlists?offset=N: a page of the signed-in person's
// Spotify playlists (owned and followed, without Spotify's own), with the
// next offset or null. 403 { reconnect: true } when their connection is
// older than the playlists permission; 404 when they aren't connected (or
// the feature is off); 502 when Spotify fails. Logged out: 401.
export async function GET(request: NextRequest): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Please log in again." }, { status: 401 });

  const result = await getPlaylistsFor(user.id, offsetParam(request));
  switch (result.kind) {
    case "hidden":
      return NextResponse.json({}, { status: 404 });
    case "reconnect":
      return NextResponse.json({ reconnect: true }, { status: 403 });
    case "failed":
      return NextResponse.json({ error: PLAYLISTS_FAILED }, { status: 502 });
    case "ok":
      return NextResponse.json({ playlists: result.playlists, next: result.next }, { headers: { "Cache-Control": "private, no-store" } });
  }
}
