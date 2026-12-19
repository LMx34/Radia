import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { getFreshDeezerPreviewUrl } from "@/lib/music/providers/deezer";
import { music, type SongPreviews } from "@/lib/music/service";

// A search result's preview, before it's been picked, used as an <audio> src:
// /api/previews/song/<Spotify ID>?from=itunes, then ?from=deezer if Apple's
// won't play (see songPreviewSources in
// src/features/pick/preview-button.tsx). Search results come from Spotify,
// which has no previews, so this asks the music service (iTunes and Deezer)
// for the song's previews and sends the browser to the one asked for.
//
// Logged-in people only. It only ever redirects to an address the music
// service has checked (Apple's preview servers) or to Deezer's own preview
// servers (getFreshDeezerPreviewUrl checks), so it can't send people anywhere
// else.

const SPOTIFY_ID = /^[0-9A-Za-z]{1,64}$/;
const NOT_FOUND = "There’s no preview for this song.";

// Each lookup asks Spotify, iTunes and Deezer, and iTunes allows only about
// 20 calls a minute, so a song's lookup is kept for a while on this server:
// playing it again, or the ?from=deezer fallback, doesn't ask again. A lookup
// still on its way is kept too, so two requests at once share it.
//
// A lookup with no Apple preview is kept for only a minute (long enough for
// the fallback straight after), as it may only mean iTunes was refusing
// calls for a moment. A failed lookup isn't kept at all.
const KEEP_MS = 10 * 60 * 1000;
const KEEP_MISS_MS = 60 * 1000;
const MAX_KEPT = 300;
const kept = new Map<string, { at: number; keepMs: number; previews: Promise<SongPreviews | null> }>();

function previewsFor(id: string): Promise<SongPreviews | null> {
  const hit = kept.get(id);
  if (hit && Date.now() - hit.at < hit.keepMs) return hit.previews;
  kept.delete(id);
  if (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value as string);

  const entry = { at: Date.now(), keepMs: KEEP_MS, previews: music.findPreviews(id) };
  kept.set(id, entry);
  entry.previews.then(
    (previews) => {
      if (!previews?.itunes) entry.keepMs = KEEP_MISS_MS;
    },
    () => {
      if (kept.get(id) === entry) kept.delete(id);
    },
  );
  return entry.previews;
}

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Please log in again." }, { status: 401 });
  }

  const { id } = await context.params;
  const from = request.nextUrl.searchParams.get("from") === "deezer" ? "deezer" : "itunes";
  if (!SPOTIFY_ID.test(id)) {
    return NextResponse.json({ error: NOT_FOUND }, { status: 404 });
  }

  let location: string | null = null;
  try {
    const previews = await previewsFor(id);
    if (from === "itunes") {
      location = previews?.itunes ?? null;
    } else if (previews?.deezerId) {
      location = await getFreshDeezerPreviewUrl(previews.deezerId);
    }
  } catch (error) {
    console.error("Looking up a song's preview failed:", error);
  }
  if (!location) {
    return NextResponse.json({ error: NOT_FOUND }, { status: 404 });
  }

  return new Response(null, {
    status: 302,
    // Apple's addresses don't expire, and Deezer's fresh ones last well beyond
    // 10 minutes, so the browser can reuse it for replays without asking again.
    headers: { Location: location, "Cache-Control": "private, max-age=600" },
  });
}

