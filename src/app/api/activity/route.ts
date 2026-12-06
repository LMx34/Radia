import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { createClient } from "@/lib/supabase/server";

// The open app says it's in use (src/features/analytics/activity-beacon.tsx).
// The database's record_visit() counts a new visit after 30 minutes away,
// for the admin centre's daily active users and visit counts.
// Logged-in people only, and only ever for themselves.
export async function POST(_request: NextRequest): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) {
    return Response.json({ error: "Please log in again." }, { status: 401 });
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_visit");
  if (error) {
    // The browser doesn't need to know: it's only bookkeeping.
    console.error("Recording a visit failed:", error.code, error.message);
  }
  return new Response(null, { status: 204 });
}
