import { Suspense } from "react";
import { loadMix } from "./load";
import { MixPanel } from "./panel";
import { MixPopout } from "./popout";

// The Midweek Mix pop-out with the mix loaded into it, for both ways of
// opening /mix (over a page, or `direct`ly). While it loads, the top bar
// shows with a placeholder the size of the prompt card.
export function MixScreen({ direct = false }: { direct?: boolean }) {
  return (
    <MixPopout direct={direct}>
      <Suspense fallback={<div aria-hidden="true" className="mx-4 h-[7.5rem] shrink-0 rounded-[18px] bg-surface-raised" />}>
        <LoadedPanel />
      </Suspense>
    </MixPopout>
  );
}

async function LoadedPanel() {
  return <MixPanel mix={await loadMix()} />;
}
