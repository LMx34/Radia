import { NextResponse, type NextRequest } from "next/server";
import { samePassword } from "@/features/notifications/secret";
import { sendAnnouncement } from "@/features/notifications/server";

// Sends the one-off announcement (sendAnnouncement) to every device, at most
// once ever. Called by GitHub Actions (.github/workflows/announcement.yml)
// with the password in ANNOUNCEMENT_SECRET, which lives only in Vercel and in
// the repository's Actions secrets. Nobody else can call it, so it doesn't
// need a login (src/lib/supabase/proxy.ts).
//
// It sends only when called with no query string at all. Anything else
// (?dry=1, or any mistyped variant) is a dry run, which sends and records
// nothing: it says how many devices it would reach and whether it has already
// gone, so the whole route can be checked on the live site the night before
// without any risk of sending by accident.

// Sending to every device can take a few seconds.
export const maxDuration = 60;

// A password shorter than this was set by mistake, so nothing is allowed.
const MIN_SECRET_LENGTH = 32;

export async function POST(request: NextRequest) {
  const secret = process.env.ANNOUNCEMENT_SECRET ?? "";
  if (secret.length < MIN_SECRET_LENGTH || !samePassword(request.headers.get("authorization"), `Bearer ${secret}`)) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }

  try {
    const result = await sendAnnouncement({ dryRun: request.nextUrl.search !== "" });
    return NextResponse.json(result);
  } catch (error) {
    console.error("Sending the announcement failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}
