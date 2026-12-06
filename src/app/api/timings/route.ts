import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { parseTimingBatch } from "@/features/analytics/timings";
import { createClient } from "@/lib/supabase/server";

// The browser's timings (searches, previews, page loads), sent in batches
// with sendBeacon or fetch (src/features/analytics/timing-queue.ts).
// Logged-in people only. They're stored for the logged-in person whatever
// the body says, and the database checks every event again.
export async function POST(request: NextRequest): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) {
    return Response.json({ error: "Please log in again." }, { status: 401 });
  }

  // sendBeacon sends text/plain, so read the text and parse it ourselves.
  let body: unknown;
  try {
    body = JSON.parse(await request.text());
  } catch {
    return Response.json({ error: "That isn’t a batch of timings." }, { status: 400 });
  }
  const events = parseTimingBatch(body);
  if (!events) {
    return Response.json({ error: "That isn’t a batch of timings." }, { status: 400 });
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_timings", { p_events: events });
  if (error) {
    console.error("Recording timings failed:", error.code, error.message);
  }
  return new Response(null, { status: 204 });
}
