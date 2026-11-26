import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { logOut } from "@/app/auth-actions";
import { Card } from "@/components/card";
import { NameForm } from "@/components/name-form";
import { PhotoForm } from "@/components/photo-form";
import { getCurrentUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Settings" };

// Your settings: your photo, your name, and logging out.
export default function SettingsPage() {
  return (
    <>
      <h1 className="mb-5 text-2xl font-semibold">Settings</h1>
      <Suspense
        fallback={<div className="h-56 rounded-3xl bg-plum/50 motion-safe:animate-pulse" />}
      >
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <PhotoForm name={user.displayName} photo={user.photo} />
      </Card>
      <Card>
        <NameForm currentName={user.displayName} />
      </Card>
      <Card>
        <p className="text-sm text-mist">Logged in as</p>
        <p className="font-semibold break-all">{user.email}</p>
        <form action={logOut} className="mt-5">
          <button
            type="submit"
            className="w-full rounded-full border border-lilac/40 py-3 font-semibold text-lilac transition hover:bg-lilac/10"
          >
            Log out
          </button>
        </form>
      </Card>
      <Link
        href={`/people/${user.id}`}
        className="text-center text-sm font-semibold text-lilac hover:underline"
      >
        ← Back to your profile
      </Link>
    </div>
  );
}
