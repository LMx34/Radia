import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import {
  PENDING_INVITE_COOKIE,
  PENDING_INVITE_COOKIE_PATH,
  needsNameConfirmation,
} from "@/features/auth/rules";
import { cleanCode, isCode, isInvitePath } from "@/features/codes/codes";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const GOOGLE_FAILED = "/login?error=google";

// Where Supabase sends people back after Google's login (see
// continueWithGoogle in src/features/auth/actions.ts). It swaps the code for
// a login, then:
// - a new Google account goes to /welcome to confirm its name, carrying the
//   invite it came with (if any): it's connected once it has confirmed;
// - an email account logging in with Google for the first time loses its
//   password and every other login. Radia never checked email addresses,
//   so this locks out anyone who registered someone else's address before
//   its real owner linked Google;
// - everyone else goes back to their invite link, or Home.
export async function GET(request: NextRequest): Promise<Response> {
  const query = request.nextUrl.searchParams;
  const code = query.get("code");
  const goTo = (path: string) => NextResponse.redirect(new URL(path, request.url));

  if (query.has("error") || !code) {
    if (query.has("error")) {
      console.error("Google login came back with an error:", query.get("error"));
    }
    return goTo(GOOGLE_FAILED);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  const user = data?.user;
  if (error || !user) {
    console.error("Finishing the Google login failed:", error?.code, error?.message);
    return goTo(GOOGLE_FAILED);
  }

  const appMetadata = user.app_metadata ?? {};
  const next = query.get("next") ?? "";
  const afterwards = isInvitePath(next) ? next : "/";

  if (needsNameConfirmation(appMetadata)) {
    // It stays hidden, and connected to nobody, until it confirms its name,
    // so its invite goes along to /welcome (confirmName connects it).
    const invite = cleanCode(query.get("invite") ?? "");
    // Also kept in a cookie, as the proxy sends them back to /welcome
    // without it if they leave and come back before confirming. Without an
    // invite, any older one in this browser is cleared.
    (await cookies()).set(PENDING_INVITE_COOKIE, isCode(invite) ? invite : "", {
      httpOnly: true,
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
      path: PENDING_INVITE_COOKIE_PATH,
      maxAge: isCode(invite) ? 60 * 60 * 24 : 0,
    });
    return goTo(isCode(invite) ? `/welcome?invite=${invite}` : "/welcome");
  }

  const providers: unknown = appMetadata.providers;
  const firstLink =
    Array.isArray(providers) &&
    providers.includes("email") &&
    providers.includes("google") &&
    appMetadata.google_linked !== true;
  if (firstLink) {
    const { error: linkError } = await createAdminClient().auth.admin.updateUserById(user.id, {
      // Nobody is ever told this password, so from now on the account logs
      // in only with Google.
      password: randomBytes(32).toString("base64url"),
      app_metadata: { google_linked: true },
    });
    if (linkError) {
      // Never leave Google linked while the old password still works: this
      // login ends too, and next time it tries again.
      console.error("Removing a linked account's password failed:", linkError.code, linkError.message);
      await supabase.auth.signOut({ scope: "local" });
      return goTo(GOOGLE_FAILED);
    }
    const { error: signOutError } = await supabase.auth.signOut({ scope: "others" });
    if (signOutError) {
      // Changing the password doesn't end logins that already exist, so
      // this matters as much as the update. Unmark the account, so the next
      // Google login tries both again, and end this login too.
      console.error("Signing out a linked account's other logins failed:", signOutError.message);
      const { error: unmarkError } = await createAdminClient().auth.admin.updateUserById(user.id, {
        app_metadata: { google_linked: false },
      });
      if (unmarkError) {
        console.error("Unmarking a linked account failed:", unmarkError.code, unmarkError.message);
      }
      await supabase.auth.signOut({ scope: "local" });
      return goTo(GOOGLE_FAILED);
    }
  }

  return goTo(afterwards);
}
