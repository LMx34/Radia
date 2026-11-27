import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

// Runs before every page request: refreshes the login and sends
// logged-out visitors to /login.
export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // Everything except Next.js internals, image files, the app manifest
    // (phones fetch that, maybe before logging in, to add Radia to the home
    // screen) and the service worker (browsers check it for updates by
    // themselves, logged in or not).
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
