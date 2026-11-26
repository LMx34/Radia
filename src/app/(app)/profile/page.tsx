import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { logOut } from "@/app/auth-actions";
import { Avatar } from "@/components/avatar";
import { getCurrentUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Your profile" };

// Your profile. For now just your name and a way to log out; past picks
// and settings arrive in Stage 1, step 6.
export default function ProfilePage() {
  return (
    <Suspense fallback={<p className="text-center text-mist">Loading…</p>}>
      <Profile />
    </Suspense>
  );
}

async function Profile() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <div className="flex flex-col items-center pt-4 text-center">
      <Avatar name={user.displayName} size="lg" />
      <h1 className="mt-4 text-2xl font-semibold">{user.displayName || "You"}</h1>
      <p className="mt-2 text-mist">Your past picks will appear here after the first reveal.</p>
      <form action={logOut} className="mt-10 w-full">
        <button
          type="submit"
          className="w-full rounded-full border border-lilac/40 py-3 font-semibold text-lilac transition hover:bg-lilac/10"
        >
          Log out
        </button>
      </form>
    </div>
  );
}
