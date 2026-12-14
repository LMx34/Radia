import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Card } from "@/components/card";
import { getCurrentUser } from "@/features/auth/current-user";
import { PENDING_INVITE_COOKIE } from "@/features/auth/rules";
import { WelcomeForm } from "@/features/auth/welcome-form";
import { cleanCode, isCode } from "@/features/codes/codes";

export const metadata: Metadata = { title: "Welcome" };

// A new Google account's one extra step: check the name friends will see
// (it starts as the name on their Google account, even if someone else
// already has it). The proxy sends them here until they've confirmed it, and
// sends everyone else away. The invite link they arrived through, if any,
// comes along as ?invite=CODE (or, if they left and came back, in a cookie
// /auth/callback set), and they're connected once they confirm.
export default function WelcomePage({ searchParams }: PageProps<"/welcome">) {
  return (
    <Card>
      <h2 className="mb-2 text-2xl font-semibold">What should your friends call you?</h2>
      <p className="mb-5 text-text-muted">You can change it later in Settings.</p>
      <Suspense fallback={<WelcomeForm currentName="" invite="" />}>
        {searchParams.then(({ invite }) => (
          <CurrentName invite={typeof invite === "string" ? invite : ""} />
        ))}
      </Suspense>
    </Card>
  );
}

async function CurrentName({ invite }: { invite: string }) {
  const user = await getCurrentUser();
  const kept = (await cookies()).get(PENDING_INVITE_COOKIE)?.value ?? "";
  const code = cleanCode(invite || kept);
  return <WelcomeForm currentName={user?.displayName ?? ""} invite={isCode(code) ? code : ""} />;
}
