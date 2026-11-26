import "server-only";
import { createClient } from "@supabase/supabase-js";

// A full-access Supabase client using the secret key. It skips the database's
// security rules, so only use it on the server, for jobs that need it
// (such as creating accounts after checking the invite code).
export function createAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SECRET_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}
