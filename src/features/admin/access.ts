import "server-only";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser, type CurrentUser } from "@/features/auth/current-user";
import { createClient } from "@/lib/supabase/server";

// The admin centre's gate. Admin accounts are listed in the database's
// `admins` table, and is_admin() answers for the logged-in person. Anyone
// else (or any trouble checking) is told the page doesn't exist, so the
// area's existence isn't revealed. The admin database functions check again
// on their own, so this gate is never the only protection.
export async function requireAdmin(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("is_admin");
  if (error) {
    console.error("Checking admin access failed:", error.code, error.message);
    notFound();
  }
  if (data !== true) notFound();
  return user;
}
