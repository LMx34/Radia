import { Suspense } from "react";
import type { Metadata } from "next";
import { Card } from "@/components/card";
import { getCurrentUser } from "@/features/auth/current-user";
import { WelcomeForm } from "@/features/auth/welcome-form";

export const metadata: Metadata = { title: "Welcome" };

// A new Google account's one extra step: check the name friends will see
// (it starts as the name on their Google account). The proxy sends them
// here until they've confirmed it, and sends everyone else away.
export default function WelcomePage() {
  return (
    <Card>
      <h2 className="mb-2 text-2xl font-semibold">What should your friends call you?</h2>
      <p className="mb-5 text-text-muted">You can change it later in Settings.</p>
      <Suspense fallback={<WelcomeForm currentName="" />}>
        <CurrentName />
      </Suspense>
    </Card>
  );
}

async function CurrentName() {
  const user = await getCurrentUser();
  return <WelcomeForm currentName={user?.displayName ?? ""} />;
}
