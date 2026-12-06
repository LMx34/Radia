import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { cleanNameQuery, isRelation, MIN_NAME_SEARCH_LENGTH, type FoundPerson } from "@/features/people/friend-requests";
import { createClient } from "@/lib/supabase/server";
import { startServerTiming } from "@/features/analytics/server-timing";

// "Find friends" on the People page, e.g. /api/people?q=sam
// Logged-in people only. The database does the searching, and decides what
// may be shown: names and profile photos, never songs.
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Please log in again." }, { status: 401 });
  }

  const query = cleanNameQuery(request.nextUrl.searchParams.get("q") ?? "");
  if (query.length < MIN_NAME_SEARCH_LENGTH) {
    return NextResponse.json({ people: [] });
  }

  const finished = startServerTiming("people-search-server");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("search_people", { p_query: query });
  if (error) {
    console.error("Searching for people failed:", error.code, error.message);
    await finished(false);
    return NextResponse.json(
      { error: "Search isn’t working right now. Please try again." },
      { status: 502 },
    );
  }

  const people: FoundPerson[] = data.flatMap((row) =>
    isRelation(row.relation)
      ? [
          {
            id: row.person_id,
            name: row.person_name,
            photo: row.person_photo ?? null,
            relation: row.relation,
            connected: row.connected,
          },
        ]
      : [],
  );
  await finished(true);
  // Never kept: who's a friend changes as soon as someone taps a button.
  return NextResponse.json({ people }, { headers: { "Cache-Control": "private, no-store" } });
}
