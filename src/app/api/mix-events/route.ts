import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { createClient } from "@/lib/supabase/server";

// What people do in the Midweek Mix (src/features/analytics/mix-events.ts),
// for the admin centre: {"kind":"open","promptId":…}, {"kind":"listen",
// "answerId":…} or {"kind":"spotify","answerId":…}. The matching database
// function records it for the logged-in caller only, and decides for itself
// whether it counts (an open prompt, an answer they may read).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Recording =
  | { fn: "record_mix_open"; args: { p_prompt_id: string } }
  | { fn: "record_mix_listen"; args: { p_answer_id: string } }
  | { fn: "record_mix_spotify_open"; args: { p_answer_id: string } };

function isId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

// The database call a body asks for, or null if it isn't a valid event.
function recordingFor(body: unknown): Recording | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const { kind, promptId, answerId } = body as Record<string, unknown>;
  if (kind === "open" && isId(promptId)) return { fn: "record_mix_open", args: { p_prompt_id: promptId } };
  if (kind === "listen" && isId(answerId)) return { fn: "record_mix_listen", args: { p_answer_id: answerId } };
  if (kind === "spotify" && isId(answerId)) return { fn: "record_mix_spotify_open", args: { p_answer_id: answerId } };
  return null;
}

export async function POST(request: NextRequest): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) {
    return Response.json({ error: "Please log in again." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(await request.text());
  } catch {
    body = null;
  }
  const recording = recordingFor(body);
  if (!recording) {
    return Response.json({ error: "That isn’t a Midweek Mix event." }, { status: 400 });
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc(recording.fn, recording.args);
  // The browser doesn't need to know: it's only bookkeeping.
  if (error) {
    console.error(`Recording a Midweek Mix event (${recording.fn}) failed:`, error.code, error.message);
  }
  return new Response(null, { status: 204 });
}
