import type { Metadata } from "next";
import { Card } from "@/components/card";

export const metadata: Metadata = { title: "Feed" };

// A placeholder until the Feed is built (Stage 1, step 5).
export default function FeedPage() {
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold">Feed</h1>
      <Card>
        <p className="text-mist">
          After each Sunday reveal, everyone’s picks will appear here. Coming soon.
        </p>
      </Card>
    </>
  );
}
