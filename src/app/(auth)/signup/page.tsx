import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/card";
import { SignupForm } from "@/components/signup-form";
import { cleanCode, codePath, formatCode, isCode, type CodeKind } from "@/lib/codes";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Sign up" };

type Invite = { code: string; kind: CodeKind; name: string };

// Sign-up. People usually arrive from a friend's or a group's invite link
// (/add/CODE or /join/CODE send logged-out visitors to /signup?code=CODE),
// so the code is filled in and the page says who invited them.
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
  const code = cleanCode(typed);
  if (!isCode(code)) return <Signup typedCode={typed.slice(0, 20)} />;

  const { data, error } = await createAdminClient().rpc("check_code", { p_code: code });
  if (error) console.error("Checking an invite code failed:", error.code, error.message);
  const match = data?.[0];
  if (!match) return <Signup typedCode={formatCode(code)} />;
  return (
    <Signup
      typedCode={formatCode(code)}
      invite={{ code, kind: match.kind === "group" ? "group" : "person", name: match.target_name }}
    />
  );
}

function Signup({ typedCode, invite }: { typedCode?: string; invite?: Invite }) {
  return (
    <>
      <Card>
        {invite && (
          <p className="mb-5 rounded-2xl bg-lilac/10 px-4 py-3 text-balance text-lilac-soft">
            {invite.kind === "group" ? (
              <>
                You’re joining <strong className="text-white">{invite.name}</strong>. You’ll see
                everyone’s songs there every Sunday.
              </>
            ) : (
              <>
                <strong className="text-white">{invite.name}</strong> invited you. You’ll be friends
                as soon as you sign up.
              </>
            )}
          </p>
        )}
        <h2 className="mb-5 text-2xl font-semibold">Create your account</h2>
        <SignupForm code={typedCode} />
      </Card>
      <p className="mt-6 text-center text-mist">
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
