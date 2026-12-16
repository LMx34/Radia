import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { spotifyOAuthSettings } from "@/features/spotify/config";
import { authoriseUrl, safeNext } from "@/features/spotify/oauth";
import {
  STATE_COOKIE,
  STATE_COOKIE_PATH,
  STATE_LIFETIME_SECONDS,
  stateCookieValue,
} from "@/features/spotify/state-cookie";
import { createClient } from "@/lib/supabase/server";

// GET /api/spotify/connect?next=<path>: starts connecting the signed-in
// person's Spotify account. It keeps a new random state (and where to come
// back to) in a short-lived httpOnly cookie, then sends them to Spotify's
// consent page; /api/spotify/callback finishes it. Logged out goes to
// /login, and with the feature switched off this address doesn't exist.
export async function GET(request: NextRequest): Promise<Response> {
  const settings = spotifyOAuthSettings();
  if (!settings) return new NextResponse(null, { status: 404 });

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return redirectWithin("/login");

  const state = randomBytes(24).toString("base64url");
  const next = safeNext(request.nextUrl.searchParams.get("next"));
  const response = NextResponse.redirect(authoriseUrl(settings, state));
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(STATE_COOKIE, stateCookieValue({ state, next, startedAt: Date.now(), userId }, settings.tokenKey), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: STATE_COOKIE_PATH,
    maxAge: STATE_LIFETIME_SECONDS,
  });
  return response;
}

// A redirect to a page on Radia, as a relative address. Next.js reports a
// request to 127.0.0.1 as "localhost", so an absolute address would move the
// browser to another host, where its login cookie doesn't apply.
function redirectWithin(path: string, status: 303 | 307 = 307): NextResponse {
  return new NextResponse(null, { status, headers: { Location: path } });
}
