import { NextResponse, type NextRequest } from "next/server";
import { samePassword } from "@/features/notifications/secret";
import { getNotificationKeys } from "@/features/notifications/server";
import { savePlaysForEveryone } from "@/features/spotify/listening-server";

// POST /api/spotify/plays: saves every connected person's recent Spotify
// plays, for the song search's suggestions. The database's timer (Supabase
// Cron, hourly; see supabase/migrations/20261217220000_spotify_listening.sql)
// calls it with the same Vault password as the notifications timer. Nobody
// else can, so it doesn't need a login (src/lib/supabase/proxy.ts). With the
// feature switched off it does nothing.
export async function POST(request: NextRequest): Promise<Response> {
  const keys = await getNotificationKeys();
  if (!keys || !samePassword(request.headers.get("authorization"), `Bearer ${keys.cronSecret}`)) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }

  try {
    return NextResponse.json(await savePlaysForEveryone());
  } catch (error) {
    console.error("Saving Spotify plays failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}
