import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { cleanCode, codePath, isCode, isInvitePath } from "@/lib/codes";
import type { Database } from "@/lib/database.types";

// Pages that logged-out visitors may see. Everything else needs a login.
const PUBLIC_PATHS = ["/login", "/signup"];

// Called by the database's timer, which has its own password instead of a
// login (see src/app/api/notifications/scheduled).
const TIMER_PATHS = ["/api/notifications/scheduled"];

// Invite links from QR codes: /add/CODE (a person) or /join/CODE (a group).
const INVITE_LINK = /^\/(?:add|join)\/([A-Za-z0-9-]{1,20})\/?$/;

// Called by src/proxy.ts on every request. It refreshes the login cookie,
// sends logged-out visitors to /login (or, from an invite link, to sign-up
// with the code filled in), and sends logged-in people away from the log-in
// and sign-up pages.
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
  const isPublic = PUBLIC_PATHS.some(
    (publicPath) => path === publicPath || path.startsWith(`${publicPath}/`),
  );

  if (!loggedIn && !isPublic && !TIMER_PATHS.includes(path)) {
    // The app's own data requests get a plain "not logged in" answer.
    // Invite links go to sign-up with the code filled in; other pages go to
    // the log-in page.
    const invite = path.match(INVITE_LINK);
    const blocked = path.startsWith("/api/")
      ? NextResponse.json({ error: "Please log in again." }, { status: 401 })
      : NextResponse.redirect(
          invite ? urlFor("/signup", request, { code: invite[1] }) : urlFor("/login", request),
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
  return response;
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
