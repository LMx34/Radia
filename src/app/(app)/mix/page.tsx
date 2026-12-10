import type { Metadata } from "next";
import { Suspense } from "react";
import { CAPS_LABEL } from "@/components/buttons";
import { Card } from "@/components/card";
import { loadCurrentPrompt, readClock } from "@/features/mix/home-cd";
import { mixState } from "@/features/mix/state";
import { BackLink } from "@/features/navigation/back-link";

export const metadata: Metadata = { title: "Midweek Mix" };

// A stand-in for the Midweek Mix until its pop-out is built (run 3 of the
// feature, docs/specs/midweek-mix.md): the CD on Home opens this. It shows
// this week's prompt, if one has opened, and whether it's open.
export default function MixPage() {
  return (
    <div className="flex flex-col gap-4">
      <BackLink fallback="/" fallbackLabel="Home" />
      <Card>
        <h1 className="font-marker text-[28px] leading-tight text-wordmark">Midweek Mix</h1>
        <Suspense fallback={<p className="mt-3 h-14 text-text-muted">Loading this week’s prompt…</p>}>
          <CurrentPrompt />
        </Suspense>
        <p className="mt-4 text-sm text-text-muted">Answering and listening are on their way.</p>
      </Card>
    </div>
  );
}

async function CurrentPrompt() {
  const prompt = await loadCurrentPrompt();
  if (!prompt) return <p className="mt-3 text-[17px] font-semibold">The first Midweek Mix drops on Tuesday</p>;
  const open = mixState(prompt, await readClock()) === "open";
  return (
    <div className="mt-3">
      <p className="text-[19px] leading-snug font-semibold text-balance">{prompt.prompt}</p>
      {open ? (
        <p className={`mt-2 ${CAPS_LABEL}`}>Open now</p>
      ) : (
        <p className="mt-2 text-[11px] font-semibold tracking-[1px] text-text-muted uppercase">Closed</p>
      )}
    </div>
  );
}
