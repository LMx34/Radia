import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { createClient } from "@/lib/supabase/server";

// The Feed showed a reveal's picks (src/features/analytics/reveal-opens.ts):
// {"revealAt": <milliseconds>}. The database's record_reveal_open() keeps the
// first time for the logged-in caller only, and decides for itself whether it
// counts (a reveal that has happened, and that they picked for).

// The reveal's time as ISO text, or null if the body isn't valid.
function revealIn(body: unknown): string | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const { revealAt } = body as Record<string, unknown>;
  if (typeof revealAt !== "number" || !Number.isInteger(revealAt)) return null;
  const date = new Date(revealAt);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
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
  const revealAt = revealIn(body);
  if (!revealAt) {
    return Response.json({ error: "That isn’t a reveal." }, { status: 400 });
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_reveal_open", { p_reveal_at: revealAt });
  // The browser doesn't need to know: it's only bookkeeping.
  if (error) {
    console.error("Recording a reveal open failed:", error.code, error.message);
  }
  return new Response(null, { status: 204 });
}
