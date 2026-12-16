import { NextResponse, type NextRequest } from "next/server";
import { spotifyOAuthSettings, type SpotifyOAuthSettings } from "@/features/spotify/config";
import { sealToken } from "@/features/spotify/crypto";
import { readCallback, safeNext } from "@/features/spotify/oauth";
import { exchangeCode, getProfile } from "@/features/spotify/spotify-accounts";
import { STATE_COOKIE, STATE_COOKIE_PATH, readStateCookie } from "@/features/spotify/state-cookie";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// GET /api/spotify/callback: where Spotify sends people back after its
// consent page (the redirect address registered with Spotify). It checks the
// state against the cookie from /api/spotify/connect, swaps the code for
// tokens, asks /v1/me who they are on Spotify, and saves the connection with
// both tokens encrypted. Every outcome goes back to the page they started
// from with spotify=<result>, and clears the cookie:
//   connected    saved
//   denied       they pressed Cancel on Spotify
//   taken        that Spotify account is connected to another Radia account
//   not-allowed  Spotify refused the account (not one of the app's 5 users)
//   error        anything else (a stale or missing cookie, network, 429, 5xx)
// Nothing secret (the code, tokens, the client secret) goes in an address
// or the logs.

type Outcome = "connected" | "denied" | "taken" | "not-allowed" | "error";

export async function GET(request: NextRequest): Promise<Response> {
  const settings = spotifyOAuthSettings();
  if (!settings) return new NextResponse(null, { status: 404 });

  const finish = (response: NextResponse) => {
    response.headers.set("Cache-Control", "no-store");
    response.cookies.set(STATE_COOKIE, "", { path: STATE_COOKIE_PATH, maxAge: 0, httpOnly: true, sameSite: "lax" });
    return response;
  };

  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (!userId) return finish(redirectWithin("/login"));

  const attempt = readStateCookie(request.cookies.get(STATE_COOKIE)?.value, settings.tokenKey);
  const next = safeNext(attempt?.next);
  const goBack = (outcome: Outcome) => {
    const to = new URL(next, "http://radia.invalid");
    to.searchParams.set("spotify", outcome);
    return finish(redirectWithin(`${to.pathname}${to.search}`, 303));
  };

  // Only the account that started this attempt may finish it.
  const expectedState = attempt && attempt.userId === userId ? attempt.state : null;
  const callback = readCallback(request.nextUrl.searchParams, expectedState);
  if (callback.kind === "denied") return goBack("denied");
  if (callback.kind === "invalid") {
    if (request.nextUrl.searchParams.has("error")) {
      console.warn("Spotify came back with an error:", request.nextUrl.searchParams.get("error")?.slice(0, 64));
    }
    return goBack("error");
  }
  return goBack(await connect(settings, userId, callback.code));
}

async function connect(settings: SpotifyOAuthSettings, userId: string, code: string): Promise<Outcome> {
  const tokens = await exchangeCode(settings, code);
  if (!tokens.ok) return "error";
  if (!tokens.value.refreshToken) {
    console.warn("Spotify's code exchange gave no refresh token.");
    return "error";
  }
  const profile = await getProfile(tokens.value.accessToken);
  if (!profile.ok) return profile.failure === "forbidden" ? "not-allowed" : "error";

  try {
    const admin = createAdminClient();
    // One Spotify account per Radia account. The unique index enforces it
    // too (23505), which catches one connected in between.
    const { data: elsewhere, error: lookupError } = await admin
      .from("spotify_connections")
      .select("user_id")
      .eq("spotify_user_id", profile.value.id)
      .neq("user_id", userId)
      .limit(1);
    if (lookupError) {
      console.error("Checking a Spotify account failed:", lookupError.code);
      return "error";
    }
    if (elsewhere && elsewhere.length > 0) return "taken";

    const now = new Date().toISOString();
    const { error } = await admin.from("spotify_connections").upsert(
      {
        user_id: userId,
        spotify_user_id: profile.value.id,
        spotify_display_name: profile.value.displayName,
        scopes: tokens.value.scopes,
        access_token: sealToken(tokens.value.accessToken, settings.tokenKey),
        refresh_token: sealToken(tokens.value.refreshToken, settings.tokenKey),
        access_expires_at: tokens.value.expiresAt.toISOString(),
        authorised_at: now,
        updated_at: now,
      },
      { onConflict: "user_id" },
    );
    if (error) {
      if (error.code === "23505") return "taken";
      console.error("Saving a Spotify connection failed:", error.code);
      return "error";
    }
    return "connected";
  } catch (error) {
    console.error("Saving a Spotify connection failed:", error instanceof Error ? error.name : "unknown");
    return "error";
  }
}

// A redirect to a page on Radia, as a relative address. Next.js reports a
// request to 127.0.0.1 as "localhost", so an absolute address would move the
// browser to another host, where its login cookie doesn't apply.
function redirectWithin(path: string, status: 303 | 307 = 307): NextResponse {
  return new NextResponse(null, { status, headers: { Location: path } });
}
