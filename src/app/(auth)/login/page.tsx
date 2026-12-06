import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { AppLoginNote } from "@/features/first-run/app-login-note";
import { Card } from "@/components/card";
import { LoginForm } from "@/features/auth/login-form";
import { isInvitePath } from "@/features/codes/codes";

export const metadata: Metadata = { title: "Log in" };

// Log in. Someone who opened an invite link while logged out can come here
// from sign-up (/login?next=/add/CODE) and is sent back to it afterwards.
export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <Suspense fallback={<Login />}>
      {searchParams.then(({ next }) => (
        <Login next={typeof next === "string" && isInvitePath(next) ? next : undefined} />
      ))}
    </Suspense>
  );
}

function Login({ next }: { next?: string }) {
  const code = next?.split("/")[2];
  return (
    <>
      <Card>
        {next ? (
          <p className="mb-5 rounded-2xl bg-lilac/10 px-4 py-3 text-balance text-text-2">
            Log in, and you’ll go straight back to your invite.
          </p>
        ) : (
          <AppLoginNote />
        )}
        <h2 className="mb-5 text-2xl font-semibold">Log in</h2>
        <LoginForm next={next} />
      </Card>
      <p className="mt-6 text-center text-text-muted">
        New here?{" "}
        <Link
          href={code ? `/signup?code=${code}` : "/signup"}
          className="font-semibold text-lilac underline-offset-4 hover:underline"
        >
          Create an account
        </Link>
      </p>
    </>
  );
}
