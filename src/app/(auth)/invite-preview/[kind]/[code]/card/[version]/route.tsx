import { NextResponse, type NextRequest } from "next/server";
import { GENERAL_CARD, cardVersion, inviteHeading } from "@/features/codes/invite-preview";
import { lookUpInvite } from "@/features/codes/look-up-invite";
import { drawShareCard } from "@/features/codes/share-card/draw";

// The picture on an invite link's preview card, "Sam invited you to Radia" or
// "Join Sunday Club on Radia" (src/features/codes/share-card/draw.tsx). The
// preview page (../../page.tsx) links to it.
//
// Its address ends with a fingerprint of the name (cardVersion), so each
// address only ever shows one name. Vercel's servers can keep it for a day,
// which keeps drawing it well within the free plan. If the code no longer
// matches that name (it's been replaced or renamed, or never matched), this
// sends you to the general card instead, without drawing anything.

const CACHE_CONTROL = "public, max-age=3600, s-maxage=86400";

export async function GET(request: NextRequest, { params }: RouteContext<"/invite-preview/[kind]/[code]/card/[version]">) {
  const { kind, code, version } = await params;
  if (kind !== "add" && kind !== "join") return new Response("Not found", { status: 404 });
  const invite = await lookUpInvite(code);
  if (!invite || cardVersion(invite) !== version) {
    return NextResponse.redirect(new URL(GENERAL_CARD, request.url));
  }
  return drawShareCard({ heading: inviteHeading(invite), cacheControl: CACHE_CONTROL });
}
