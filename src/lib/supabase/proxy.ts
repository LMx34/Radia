import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/lib/database.types";

// Pages that logged-out visitors may see. Everything else needs a login.
const PUBLIC_PATHS = ["/login", "/signup"];

// Called by src/proxy.ts on every request. It refreshes the login cookie,
// sends logged-out visitors to /login, and sends logged-in people away from
// the log-in and sign-up pages.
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

  if (!loggedIn && !isPublic) {
    // The app's own data requests get a plain "not logged in" answer;
    // people get sent to the log-in page.
    const blocked = path.startsWith("/api/")
      ? NextResponse.json({ error: "Please log in again." }, { status: 401 })
      : NextResponse.redirect(urlFor("/login", request));
    return keepLogin(blocked, response, authHeaders);
  }
  if (loggedIn && isPublic) {
    return keepLogin(NextResponse.redirect(urlFor("/", request)), response, authHeaders);
  }
  return response;
}

function urlFor(pathname: string, request: NextRequest) {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = "";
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
