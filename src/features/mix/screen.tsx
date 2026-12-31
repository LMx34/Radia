import { Suspense } from "react";
import { loadMix } from "./load";
import { loadRackAndDetails } from "./load-rack";
import { MixPanel } from "./panel";
import { MixPopout } from "./popout";
import { mixState } from "./state";

// The Midweek Mix pop-out with the mix loaded into it, for both ways of
// opening /mix (over a page, or `direct`ly). While it loads, the top bar
// shows with a placeholder the size of the prompt card. `person` is the user
// ID in /mix?person=… (the Feed's story bar links there), whose answer the
// stories open at.
export function MixScreen({
  direct = false,
  person,
}: {
  direct?: boolean;
  person: Promise<string | null>;
  // Stub for /feature mix-see-first: replaced by the implementation.
  // (Optional until the pages pass it.)
  add?: Promise<boolean>;
}) {
  return (
    <MixPopout direct={direct}>
      <Suspense fallback={<div aria-hidden="true" className="mx-4 h-[7.5rem] shrink-0 rounded-[18px] bg-mix-card" />}>
        <LoadedPanel person={person} />
      </Suspense>
    </MixPopout>
  );
}

async function LoadedPanel({ person }: { person: Promise<string | null> }) {
  const [mix, at] = await Promise.all([loadMix(), person]);
  // Everyone's answers are only worth reading once you can see them: you've
  // answered, or it has closed. (While it's open and you haven't answered,
  // the database would only give back nothing.)
  if (mix.status !== "ready" || (!mix.answer && mixState(mix.prompt, mix.now) === "open")) {
    return <MixPanel mix={mix} />;
  }
  const { rack, details } = await loadRackAndDetails(mix.prompt.id);
  return <MixPanel mix={mix} rack={rack} details={details} person={at} />;
}
