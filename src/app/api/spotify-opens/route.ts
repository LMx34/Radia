import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { createClient } from "@/lib/supabase/server";

// A post's "Open in Spotify" pill was tapped (src/features/posts/spotify-pill.tsx).
// The database's record_spotify_open() adds 1 to the caller's count for today,
// for the admin centre's Spotify opens figures. Logged-in people only, and
// only ever for themselves. Anything in the body is ignored.
export async function POST(request: NextRequest): Promise<Response> {
  void request;
  const user = await getCurrentUser();
  if (!user) {
    return Response.json({ error: "Please log in again." }, { status: 401 });
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_spotify_open");
  // The browser doesn't need to know: it's only bookkeeping.
  if (error) {
    console.error("Recording a Spotify open failed:", error.code, error.message);
  }
  return new Response(null, { status: 204 });
}
