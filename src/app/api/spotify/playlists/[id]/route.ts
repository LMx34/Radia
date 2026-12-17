import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { getPlaylistSongsFor } from "@/features/spotify/listening-server";
import { offsetParam, PLAYLIST_FAILED, PLAYLIST_NOT_LISTED } from "@/features/spotify/listening-routes";

// GET /api/spotify/playlists/[id]?offset=N: one of the signed-in person's
// playlists, its name and a page of its songs (like search results), with the
// next offset or null. 404 with a message for a playlist Spotify won't list;
// 404 {} when they aren't connected (or the feature is off), or for an ID
// that can't be a Spotify one; 403 { reconnect: true } for a connection older
// than the playlists permission; 502 when Spotify fails. Logged out: 401.
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Please log in again." }, { status: 401 });

  const { id } = await context.params;
  if (!/^[0-9A-Za-z]{1,64}$/.test(id)) return NextResponse.json({}, { status: 404 });

  const result = await getPlaylistSongsFor(user.id, id, offsetParam(request));
  switch (result.kind) {
    case "hidden":
      return NextResponse.json({}, { status: 404 });
    case "reconnect":
      return NextResponse.json({ reconnect: true }, { status: 403 });
    case "not-found":
      return NextResponse.json({ error: PLAYLIST_NOT_LISTED }, { status: 404 });
    case "failed":
      return NextResponse.json({ error: PLAYLIST_FAILED }, { status: 502 });
    case "ok":
      return NextResponse.json(
        { name: result.name, songs: result.songs, next: result.next },
        { headers: { "Cache-Control": "private, no-store" } },
      );
  }
}
