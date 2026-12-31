import type { Metadata } from "next";
import { ADD_PARAM, addParam, PERSON_PARAM, personParam } from "@/features/mix/bar";
import { MixScreen } from "@/features/mix/screen";

export const metadata: Metadata = { title: "Midweek Mix" };

// The Midweek Mix pop-out, opened from a page in Radia (Home's CD, or the
// Feed's story bar): Next.js intercepts /mix and shows it over that page,
// which stays behind it. Back closes it. (Opened directly, /mix shows
// src/app/(app)/mix/page.tsx.) /mix?person=<user ID> opens the stories at
// that person's answer, and /mix?add=1 the song search.
export default function MixOverPage({ searchParams }: PageProps<"/mix">) {
  return (
    <MixScreen
      person={searchParams.then((params) => personParam(params[PERSON_PARAM]))}
      add={searchParams.then((params) => addParam(params[ADD_PARAM]))}
    />
  );
}
