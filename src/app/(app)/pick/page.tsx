import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/card";

export const metadata: Metadata = { title: "Pick a song" };

// A placeholder until the song picker is built (Stage 1, step 4).
export default function PickPage() {
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold">Pick a song</h1>
      <Card>
        <p className="text-mist">Song search is coming in the next update.</p>
        <Link href="/" className="mt-4 inline-block font-semibold text-lilac hover:underline">
          ← Back to the countdown
        </Link>
      </Card>
    </>
  );
}
