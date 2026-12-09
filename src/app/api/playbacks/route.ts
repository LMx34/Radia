import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/ids";

// A preview started playing (src/features/pick/preview-button.tsx). The
// database's record_playback() adds 1 to the caller's count for today, for
// the admin centre's playback figures. Logged-in people only, and only ever
// for themselves.
//
// A post's preview also sends {"pickId": "<id>"}: then record_post_listen()
// records the caller as a listener of that post too, for its listen count
// (the database decides whether they may). The body is read as JSON whatever
// its content type says, as the browser sends it as plain text.
export async function POST(request: NextRequest): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) {
    return Response.json({ error: "Please log in again." }, { status: 401 });
  }

  const pickId = await pickIdFrom(request);
  const supabase = await createClient();
  const [playback, listen] = await Promise.all([
    supabase.rpc("record_playback"),
    pickId ? supabase.rpc("record_post_listen", { pick_id: pickId }) : Promise.resolve({ error: null }),
  ]);
  // The browser doesn't need to know: it's only bookkeeping.
  if (playback.error) {
    console.error("Recording a playback failed:", playback.error.code, playback.error.message);
  }
  if (listen.error) {
    console.error("Recording a post listen failed:", listen.error.code, listen.error.message);
  }
  return new Response(null, { status: 204 });
}

// The post's pick ID from the body, or null for no body, a body that isn't
// JSON, or a pickId that isn't a UUID.
async function pickIdFrom(request: NextRequest): Promise<string | null> {
  try {
    const body: unknown = JSON.parse(await request.text());
    if (body === null || typeof body !== "object" || Array.isArray(body)) return null;
    const pickId = (body as { pickId?: unknown }).pickId;
    return typeof pickId === "string" && isUuid(pickId) ? pickId : null;
  } catch {
    return null;
  }
}
