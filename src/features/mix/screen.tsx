import { Suspense } from "react";
import { loadMix } from "./load";
import { loadRackAndDetails } from "./load-rack";
import { MixPanel } from "./panel";
import { MixPopout } from "./popout";

// The Midweek Mix pop-out with the mix loaded into it, for both ways of
// opening /mix (over a page, or `direct`ly). While it loads, the top bar
// shows with a placeholder the size of the prompt card. `person` is the user
// ID in /mix?person=… (the Feed's story bar links there), whose answer the
// stories open at; `add` is whether it opens at the song search (/mix?add=1,
// from the bar's "Your mix").
export function MixScreen({
  direct = false,
  person,
  add,
}: {
  direct?: boolean;
  person: Promise<string | null>;
  add: Promise<boolean>;
}) {
  return (
    <MixPopout direct={direct}>
      <Suspense fallback={<div aria-hidden="true" className="mx-4 h-[7.5rem] shrink-0 rounded-[18px] bg-mix-card" />}>
        <LoadedPanel person={person} add={add} />
      </Suspense>
    </MixPopout>
  );
}

async function LoadedPanel({ person, add }: { person: Promise<string | null>; add: Promise<boolean> }) {
  const [mix, at, adding] = await Promise.all([loadMix(), person, add]);
  if (mix.status !== "ready") return <MixPanel mix={mix} />;
  const { rack, details } = await loadRackAndDetails(mix.prompt.id);
  return <MixPanel mix={mix} rack={rack} details={details} person={at} add={adding} />;
}
