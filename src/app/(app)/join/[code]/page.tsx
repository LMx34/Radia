import type { Metadata } from "next";
import { CodeLanding } from "@/components/code-landing";

export const metadata: Metadata = { title: "Join a group" };

// Where a group's QR code or invite link leads.
export default function JoinGroupPage({ params }: PageProps<"/join/[code]">) {
  return <CodeLanding code={params.then(({ code }) => code)} />;
}
