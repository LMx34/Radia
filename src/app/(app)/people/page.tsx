import type { Metadata } from "next";
import { Card } from "@/components/card";

export const metadata: Metadata = { title: "People" };

// A placeholder until the People list is built (Stage 1, step 6).
export default function PeoplePage() {
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold">People</h1>
      <Card>
        <p className="text-mist">Everyone in Radia will be listed here. Coming soon.</p>
      </Card>
    </>
  );
}
