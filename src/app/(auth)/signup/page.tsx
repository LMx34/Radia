import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/card";
import { GoogleButton } from "@/features/auth/google-button";
import { SignupForm } from "@/features/auth/signup-form";
import { cleanCode, codePath, isCode, type CodeKind } from "@/features/codes/codes";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Sign up" };

type Invite = { code: string; kind: CodeKind; name: string };

// Sign-up: a name, email and password, with no code needed. People often
// arrive from a friend's or a group's invite link (/add/CODE or /join/CODE
// send logged-out visitors to /signup?code=CODE). Then the page says who
// invited them, and they're connected once they've signed up.
export default function SignupPage({ searchParams }: PageProps<"/signup">) {
  return (
    <Suspense fallback={<Signup />}>
      {searchParams.then(({ code }) => (
        <InvitedSignup typed={typeof code === "string" ? code : ""} />
      ))}
    </Suspense>
  );
}

async function InvitedSignup({ typed }: { typed: string }) {
  if (!typed) return <Signup />;
  const code = cleanCode(typed);
  if (!isCode(code)) return <Signup linkStopped />;

  const { data, error } = await createAdminClient().rpc("check_code", { p_code: code });
  if (error) {
    console.error("Checking an invite code failed:", error.code, error.message);
    return <Signup />;
  }
  const match = data?.[0];
  if (!match) return <Signup linkStopped />;
  return (
    <Signup
      invite={{ code, kind: match.kind === "group" ? "group" : "person", name: match.target_name }}
    />
  );
}

// `linkStopped`: they came from an invite link whose code has been replaced
// (or was never right). They can still sign up, just without being connected.
function Signup({ invite, linkStopped = false }: { invite?: Invite; linkStopped?: boolean }) {
  return (
    <>
      <Card>
        {invite && (
          <p className="mb-5 rounded-2xl bg-lilac/10 px-4 py-3 text-balance text-text-2">
            {invite.kind === "group" ? (
              <>
                You’re joining <strong className="text-text">{invite.name}</strong>. You’ll see
                everyone’s songs there every Sunday.
              </>
            ) : (
              <>
                <strong className="text-text">{invite.name}</strong> invited you. You’ll be friends
                as soon as you sign up.
              </>
            )}
          </p>
        )}
        {linkStopped && (
          <p className="mb-5 rounded-2xl bg-lilac/10 px-4 py-3 text-balance text-text-2">
            That invite link has stopped working, but you can still sign up and add your friends
            afterwards.
          </p>
        )}
        <h2 className="mb-5 text-2xl font-semibold">Create your account</h2>
        <GoogleButton code={invite?.code} />
        <SignupForm inviteCode={invite?.code} />
      </Card>
      <p className="mt-6 text-center text-text-muted">
        Already have an account?{" "}
        <Link
          href={invite ? `/login?next=${codePath(invite.kind, invite.code)}` : "/login"}
          className="font-semibold text-lilac underline-offset-4 hover:underline"
        >
          Log in
        </Link>
      </p>
    </>
  );
}
