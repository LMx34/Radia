import { NextResponse, type NextRequest } from "next/server";
import { writeReport } from "@/features/agents/reports/write";
import { samePassword } from "@/features/notifications/secret";
import { getNotificationKeys } from "@/features/notifications/server";

// Writes the weekly report for Radia Agents, or carries on with it. The live
// database's timer (see the radia_agents_reports migration) calls this every
// 10 minutes on Monday afternoons, with its password. Nobody else can, so it
// doesn't need a login (src/lib/supabase/proxy.ts).

// The most Vercel's free plan allows. writeReport stops just before.
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  const keys = await getNotificationKeys();
  if (!keys || !samePassword(request.headers.get("authorization"), `Bearer ${keys.cronSecret}`)) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }
  return NextResponse.json(await writeReport({ now: Date.now() }));
}
