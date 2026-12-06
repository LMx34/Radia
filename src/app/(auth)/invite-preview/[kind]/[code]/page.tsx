import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PRIMARY_BUTTON } from "@/components/buttons";
import { Card } from "@/components/card";
import { cleanCode } from "@/features/codes/codes";
import { SHARE_DESCRIPTION, inviteTitle } from "@/features/codes/invite-preview";
import { lookUpInvite } from "@/features/codes/look-up-invite";
import { getSiteOrigin } from "@/features/codes/site";

// What link-preview services (iMessage, WhatsApp…) are shown for an invite
// link. People who aren't logged in are sent from /add/CODE or /join/CODE to
// sign-up, so the proxy (src/lib/supabase/proxy.ts) shows these services
// this page at the same address instead. Its details make the preview card,
// and opengraph-image.tsx here draws the card's picture. Anyone who lands on
// it sees the invitation and a button to sign up.

type Props = PageProps<"/invite-preview/[kind]/[code]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { kind, code } = await params;
  if (kind !== "add" && kind !== "join") notFound();
  const title = inviteTitle(await lookUpInvite(code));
  return {
    title: { absolute: title },
    description: SHARE_DESCRIPTION,
    robots: { index: false, follow: false },
    openGraph: {
      type: "website",
      siteName: "Radia",
      title,
      description: SHARE_DESCRIPTION,
      url: `${await getSiteOrigin()}/${kind}/${encodeURIComponent(code)}`,
    },
    twitter: { card: "summary_large_image", title, description: SHARE_DESCRIPTION },
  };
}

export default function InvitePreviewPage({ params }: Props) {
  return (
    <Suspense fallback={<div className="h-48 rounded-[18px] bg-surface motion-safe:animate-pulse" />}>
      {params.then(({ code }) => (
        <Invitation typed={code} />
      ))}
    </Suspense>
  );
}

async function Invitation({ typed }: { typed: string }) {
  const invite = await lookUpInvite(typed);
  const code = cleanCode(typed);
  return (
    <Card>
      <h2 className="text-2xl font-semibold text-balance">{inviteTitle(invite)}</h2>
      <p className="mt-2 text-balance text-text-muted">{SHARE_DESCRIPTION}</p>
      <Link href={invite ? `/signup?code=${code}` : "/signup"} className={`${PRIMARY_BUTTON} mt-6 w-full`}>
        Sign up
      </Link>
    </Card>
  );
}
