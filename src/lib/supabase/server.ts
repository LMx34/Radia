import "server-only";
import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import type { Database } from "@/lib/database.types";

// A Supabase client for Server Components and Server Actions, acting as the
// logged-in user (or as a visitor if nobody is logged in). It reads the login
// cookie, so pages must call it inside <Suspense>.
// Make a new client for every request; never share one between requests.
export async function createClient() {
  // Checking a login compares its expiry with the clock, so keep everything
  // personal out of pages Next.js builds ahead of time (including prefetches).
  await io();
  const cookieStore = await cookies();

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Server Components can't set cookies. That's fine, because
            // proxy.ts refreshes logins on every request.
          }
        },
      },
    },
  );
}
