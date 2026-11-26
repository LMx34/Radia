import { Suspense } from "react";
import { redirect } from "next/navigation";
import { logOut } from "@/app/auth-actions";
import { Card } from "@/components/card";
import { getCurrentUser } from "@/lib/auth";

// Home. A placeholder until the stereo countdown is built (Stage 1, step 3).
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10">
      <h1 className="mb-8 text-center font-script text-6xl text-lilac">Radia</h1>
      <Suspense
        fallback={
          <Card>
            <p className="text-mist">Loading…</p>
          </Card>
        }
      >
        <Welcome />
      </Suspense>
    </main>
  );
}

async function Welcome() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <Card>
      <p className="text-2xl font-semibold">Hi, {user.displayName || "there"}!</p>
      <p className="mt-2 text-mist">
        You’re logged in. The countdown stereo arrives in the next step.
      </p>
      <form action={logOut} className="mt-6">
        <button
          type="submit"
          className="w-full rounded-full border border-lilac/40 py-3 font-semibold text-lilac transition hover:bg-lilac/10"
        >
          Log out
        </button>
      </form>
    </Card>
  );
}
