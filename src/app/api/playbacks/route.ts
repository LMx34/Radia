import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { createClient } from "@/lib/supabase/server";

// A preview started playing (src/features/pick/preview-button.tsx). The
// database's record_playback() adds 1 to the caller's count for today, for
// the admin centre's playback figures. Logged-in people only, and only ever
// for themselves.
export async function POST(_request: NextRequest): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) {
    return Response.json({ error: "Please log in again." }, { status: 401 });
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_playback");
  if (error) {
    // The browser doesn't need to know: it's only bookkeeping.
    console.error("Recording a playback failed:", error.code, error.message);
  }
  return new Response(null, { status: 204 });
}
