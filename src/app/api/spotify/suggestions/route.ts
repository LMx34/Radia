import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { getSuggestionsFor } from "@/features/spotify/listening-server";

// GET /api/spotify/suggestions: the signed-in person's most played songs of
// the last 7 days, with their play counts, for the empty song search
// (src/features/spotify/listening-server.ts). 404 for anyone who isn't
// connected to Spotify (or with the feature off), so the search looks as it
// always has. Logged out: 401.
// The request itself says nothing more (no query).
export async function GET(request: NextRequest): Promise<Response> {
  void request;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Please log in again." }, { status: 401 });

  const result = await getSuggestionsFor(user.id);
  if (result.kind === "hidden") return NextResponse.json({}, { status: 404, headers: NO_STORE });
  return NextResponse.json({ suggestions: result.suggestions }, { headers: NO_STORE });
}

// Plays change all the time: never kept by the browser.
const NO_STORE = { "Cache-Control": "private, no-store" };
