import "server-only";
import { createClient } from "@/lib/supabase/server";

export type CurrentUser = {
  id: string;
  email: string;
  displayName: string;
};

// The logged-in user, or null if nobody is logged in.
// It reads the login cookie, so call it inside <Suspense>.
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims) return null;

  const displayName = claims.user_metadata?.display_name;
  return {
    id: claims.sub,
    email: typeof claims.email === "string" ? claims.email : "",
    displayName: typeof displayName === "string" ? displayName : "",
  };
}
