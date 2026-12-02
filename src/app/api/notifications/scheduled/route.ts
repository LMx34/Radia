import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { isUuid } from "@/lib/ids";
import { getNotificationKeys, sendScheduledNotifications } from "@/features/notifications/server";

// The weekly notifications (the Sunday reminder and the reveal). The live
// database's timer (Supabase Cron, see the notifications migration) calls
// this every 15 minutes with its password; it sends whatever is due, once.
// Nobody else can call it, so it doesn't need a login (src/lib/supabase/proxy.ts).
export async function POST(request: NextRequest) {
  const keys = await getNotificationKeys();
  if (!keys || !samePassword(request.headers.get("authorization"), `Bearer ${keys.cronSecret}`)) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }

  // For tests on the local dev server only: pretend it's another time, and
  // send only to some people. Ignored on the real site.
  const testing = process.env.NODE_ENV !== "production";
  const params = request.nextUrl.searchParams;
  const pretendNow = testing ? Date.parse(params.get("now") ?? "") : Number.NaN;
  const onlyFor = testing && params.has("only") ? (params.get("only") ?? "").split(",").filter(isUuid) : undefined;

  try {
    const result = await sendScheduledNotifications(Number.isNaN(pretendNow) ? Date.now() : pretendNow, onlyFor);
    return NextResponse.json(result);
  } catch (error) {
    console.error("Sending the weekly notifications failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}

// Compares in constant time, so the password can't be guessed bit by bit.
function samePassword(given: string | null, expected: string): boolean {
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return given !== null && timingSafeEqual(digest(given), digest(expected));
}
