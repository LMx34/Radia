import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card } from "@/components/card";
import { getMySpotifyStatus } from "@/features/spotify/actions";
import { SignUpStep } from "@/features/spotify/sign-up-step";

export const metadata: Metadata = { title: "Connect Spotify" };

// A new account's optional last step, straight after choosing their name
// (sign-up, or /welcome for Google): connecting their Spotify account.
// "Skip for now" goes Home. Anyone already connected, or with the feature
// switched off, is sent Home.
export default function ConnectSpotifyPage() {
  return (
    <Card>
      <h2 className="mb-2 text-2xl font-semibold">Connect your Spotify</h2>
      <p className="mb-5 text-text-muted">
        Link your Spotify account to Radia. It’s optional, and you can disconnect any time in Settings.
      </p>
      <Suspense fallback={<div className="h-28 rounded-[18px] motion-safe:animate-pulse" />}>
        <Choices />
      </Suspense>
    </Card>
  );
}

async function Choices() {
  const status = await getMySpotifyStatus();
  if (!status.enabled || status.connected) redirect("/");
  return <SignUpStep />;
}
