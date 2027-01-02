import { NextResponse, type NextRequest } from "next/server";
import { syncPullRequests } from "@/features/agents/sync";
import { samePassword } from "@/features/notifications/secret";
import { getNotificationKeys } from "@/features/notifications/server";

// Copies the pull requests from GitHub for Radia Agents. The live database's
// timer (see the radia_agents_data migration) calls this every night, and
// before Monday's report, with its password. Nobody else can, so it doesn't
// need a login (src/lib/supabase/proxy.ts).
export async function POST(request: NextRequest) {
  const keys = await getNotificationKeys();
  if (!keys || !samePassword(request.headers.get("authorization"), `Bearer ${keys.cronSecret}`)) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }
  const result = await syncPullRequests();
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
