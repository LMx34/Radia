import type { Metadata } from "next";
import { ADD_PARAM, addParam, PERSON_PARAM, personParam } from "@/features/mix/bar";
import { MixScreen } from "@/features/mix/screen";

export const metadata: Metadata = { title: "Midweek Mix" };

// The Midweek Mix pop-out opened directly: a link to /mix, a refresh, or the
// Home Screen app reopening on it. It shows over the empty app, and closing
// it goes to Home. (Opened from a page in Radia, the pop-out shows over that
// page instead: src/app/(app)/@modal/(.)mix/page.tsx.) /mix?person=<user ID>
// opens the stories at that person's answer, and /mix?add=1 the song search.
export default function MixPage({ searchParams }: PageProps<"/mix">) {
  return (
    <MixScreen
      direct
      person={searchParams.then((params) => personParam(params[PERSON_PARAM]))}
      add={searchParams.then((params) => addParam(params[ADD_PARAM]))}
    />
  );
}
