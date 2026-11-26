import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type CurrentUser = {
  id: string;
  email: string;
  displayName: string;
  photo: string | null; // their profile photo in storage, if they have one
};

// The logged-in user, or null if nobody is logged in. The name comes from
// their profile, so a change made in Settings shows everywhere.
// It reads the login cookie, so call it inside <Suspense>. Calls made while
// building one page share a single lookup.
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name, avatar_url")
    .eq("id", claims.sub)
    .maybeSingle();
  const signUpName = claims.user_metadata?.display_name;

  return {
    id: claims.sub,
    email: typeof claims.email === "string" ? claims.email : "",
    displayName: profile?.display_name ?? (typeof signUpName === "string" ? signUpName : ""),
    photo: profile?.avatar_url ?? null,
  };
});
