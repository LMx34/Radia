import type { Metadata } from "next";
import { CodeLanding } from "@/components/code-landing";

export const metadata: Metadata = { title: "Add a friend" };

// Where someone's personal QR code or invite link leads.
export default function AddFriendPage({ params }: PageProps<"/add/[code]">) {
  return <CodeLanding code={params.then(({ code }) => code)} />;
}
