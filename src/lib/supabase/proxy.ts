import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { cleanCode, codePath, isCode, isInvitePath } from "@/features/codes/codes";
import { LINK_PREVIEW_BOTS } from "@/features/codes/link-preview-bots";
import type { Database } from "@/lib/database.types";
import { needsNameConfirmation } from "@/features/auth/rules";
import { RESUMABLE_PATH, RESUME_COOKIE } from "@/features/navigation/resume";

// Pages that logged-out visitors may see (logged-in people go Home from
// them). Everything else needs a login.
const PUBLIC_PATHS = ["/login", "/signup", "/forgot-password"];

// Where a password reset email's link goes. It opens logged in or out, as
// someone may open the email on a device where they (or someone else) are
// logged in, and saving the new password logs in as the link's account.
const RESET_PASSWORD = "/reset-password";

// Called from outside the app with their own password instead of a login:
// the database's timer (see src/app/api/notifications/scheduled) and the
// one-off announcement's GitHub Actions schedule (…/announcement), and the
// hourly job saving people's Spotify plays (src/app/api/spotify/plays).
const TIMER_PATHS = ["/api/notifications/scheduled", "/api/notifications/announcement", "/api/spotify/plays"];

// Where Supabase sends people back from Google's login. It finishes the
// login itself, so it's reached logged in or out and never redirected.
const OAUTH_CALLBACK = "/auth/callback";

// Addresses under /api/ that the browser goes to as pages (to and from
// Spotify's consent page), so logged out they go to the log-in page rather
// than getting the data requests' plain 401. They check the login themselves.
const BROWSER_API_PATHS = ["/api/spotify/connect", "/api/spotify/callback"];

// Where a new Google account confirms its name, once.
const WELCOME = "/welcome";

// Invite links from QR codes: /add/CODE (a person) or /join/CODE (a group).
const INVITE_LINK = /^\/(add|join)\/([A-Za-z0-9-]{1,20})\/?$/;

// For link previews, open to everyone, logged in or not: an invite link's
// preview page (src/app/(auth)/invite-preview) and the preview cards'
// pictures (its card/VERSION, the general invitation's card, and the site's
// own opengraph-image).
const OPEN_PATHS =
  /^\/(?:invite-preview\/(?:card|(?:add|join)\/[A-Za-z0-9-]{1,20}(?:\/card\/[a-z0-9]{1,16})?)|opengraph-image[\w-]*)\/?$/;

// Just the invite cards' pictures. Vercel keeps each by its whole address,
// so a made-up query string (?x=1) would have it drawn afresh; it's dropped
// first. (Not the site's own picture: Next adds a version there, after a ?.)
const INVITE_PICTURES = /^\/invite-preview\/(?:card|(?:add|join)\/[A-Za-z0-9-]{1,20}\/card\/[a-z0-9]{1,16})\/?$/;

// Called by src/proxy.ts on every request. It refreshes the login cookie,
// sends logged-out visitors to /login (or, from an invite link, to sign-up,
// which keeps the code), sends logged-in people away from the log-in and
// sign-up pages, and puts the Home Screen app back where you were when iOS
// reopens it on Home. Link-preview services (iMessage, WhatsApp…) opening an
// invite link see its preview page instead of being sent to sign-up.
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  // Headers Supabase asks us to send whenever it updates the login cookie,
  // so that no shared cache ever stores one person's login.
  const authHeaders: Record<string, string> = {};

  // Make a new client for every request; never share one between requests.
  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          Object.assign(authHeaders, headers);
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
          Object.entries(authHeaders).forEach(([key, value]) =>
            response.headers.set(key, value),
          );
        },
      },
    },
  );

  // Don't add code between creating the client and getClaims(). This call
  // refreshes the login, and getting it wrong logs people out at random.
  const { data } = await supabase.auth.getClaims();
  const loggedIn = Boolean(data?.claims);

  const path = request.nextUrl.pathname;
  if (path === OAUTH_CALLBACK) return response;
  // Before /welcome's redirect too: a reset link never goes anywhere else first.
  if (path === RESET_PASSWORD) return response;

  // A new Google account confirms its name before anything else (the app's
  // data requests still work). Nobody else has anything to do there.
  if (loggedIn && !path.startsWith("/api/")) {
    const confirming = needsNameConfirmation(appMetadataOf(data?.claims));
    if (confirming && path !== WELCOME) {
      return keepLogin(NextResponse.redirect(urlFor(WELCOME, request)), response, authHeaders);
    }
    if (!confirming && path === WELCOME) {
      return keepLogin(NextResponse.redirect(urlFor("/", request)), response, authHeaders);
    }
  }

  const isPublic = PUBLIC_PATHS.some(
    (publicPath) => path === publicPath || path.startsWith(`${publicPath}/`),
  );

  if (OPEN_PATHS.test(path)) {
    if (request.nextUrl.search && INVITE_PICTURES.test(path)) {
      return keepLogin(NextResponse.redirect(urlFor(path, request)), response, authHeaders);
    }
    return response;
  }

  if (!loggedIn && !isPublic && !TIMER_PATHS.includes(path)) {
    // A link-preview service gets the invite's preview page, at the same
    // address, so the card in the chat names who it's from rather than
    // showing the sign-up page.
    const invite = path.match(INVITE_LINK);
    if (invite && LINK_PREVIEW_BOTS.test(request.headers.get("user-agent") ?? "")) {
      return keepLogin(
        NextResponse.rewrite(urlFor(`/invite-preview/${invite[1]}/${invite[2]}`, request)),
        response,
        authHeaders,
      );
    }
    // The app's own data requests get a plain "not logged in" answer.
    // Invite links go to sign-up, which keeps the code; other pages go to
    // the log-in page.
    const blocked = path.startsWith("/api/") && !BROWSER_API_PATHS.includes(path)
      ? NextResponse.json({ error: "Please log in again." }, { status: 401 })
      : NextResponse.redirect(
          invite ? urlFor("/signup", request, { code: invite[2] }) : urlFor("/login", request),
        );
    return keepLogin(blocked, response, authHeaders);
  }
  if (loggedIn && isPublic) {
    return keepLogin(
      NextResponse.redirect(urlFor(inviteToResume(request) ?? "/", request)),
      response,
      authHeaders,
    );
  }
  const resumeAt = loggedIn ? placeToResume(request) : null;
  if (resumeAt) {
    return keepLogin(NextResponse.redirect(urlFor(resumeAt, request)), response, authHeaders);
  }
  return response;
}

function appMetadataOf(claims: unknown): Record<string, unknown> | null {
  const appMetadata = (claims as { app_metadata?: unknown } | null | undefined)?.app_metadata;
  return appMetadata && typeof appMetadata === "object"
    ? (appMetadata as Record<string, unknown>)
    : null;
}

// The Home Screen app notes the page you're on in a cookie that lasts 30
// minutes (see src/features/navigation/resume.ts). If the app opens on Home while it's
// there (iOS can close it in the background, then start it afresh on
// Home), go straight back to that page. Only for Home opening as a whole
// page: moving to Home within Radia doesn't count (and clears the cookie).
function placeToResume(request: NextRequest): string | null {
  const { pathname, search } = request.nextUrl;
  if (pathname !== "/" || search || request.method !== "GET") return null;
  const headers = request.headers;
  const wholePage =
    !headers.has("rsc") &&
    !headers.has("next-router-prefetch") &&
    (headers.get("sec-fetch-dest") ?? "document") === "document";
  if (!wholePage) return null;
  let path = "";
  try {
    path = decodeURIComponent(request.cookies.get(RESUME_COOKIE)?.value ?? "");
  } catch {
    return null;
  }
  return RESUMABLE_PATH.test(path) ? path : null;
}

// A logged-in person opening a sign-up or log-in link that carries an
// invite goes to the invite instead (where one tap adds the friend or
// joins the group).
function inviteToResume(request: NextRequest): string | null {
  const { pathname, searchParams } = request.nextUrl;
  const next = searchParams.get("next") ?? "";
  if (pathname === "/login" && isInvitePath(next)) return next;
  const code = cleanCode(searchParams.get("code") ?? "");
  if (pathname === "/signup" && isCode(code)) return codePath("person", code);
  return null;
}

function urlFor(pathname: string, request: NextRequest, search: Record<string, string> = {}) {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = new URLSearchParams(search).toString();
  return url;
}

// Copies any login cookies Supabase just updated onto a different response.
function keepLogin(
  target: NextResponse,
  from: NextResponse,
  headers: Record<string, string>,
) {
  from.cookies.getAll().forEach((cookie) => target.cookies.set(cookie));
  Object.entries(headers).forEach(([key, value]) => target.headers.set(key, value));
  return target;
}
