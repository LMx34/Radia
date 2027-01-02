"use client";

import { useId, useState, useTransition } from "react";
import { FIELD } from "@/features/admin/ui";
import { markRecommendation } from "../actions";
import { BUTTON } from "../buttons";
import { MAX_NOTE } from "../limits";
import type { RecommendationStatus } from "./load";

const BUTTONS: Record<RecommendationStatus, string> = { done: "Mark done", dropped: "Mark dropped", open: "Open again" };

// Says what became of a recommendation, with a note. Any admin can, and the
// last one counts.
export function MarkRecommendation({ id, status, note }: { id: string; status: RecommendationStatus; note: string | null }) {
  const noticeId = useId();
  const [choosing, setChoosing] = useState<RecommendationStatus | null>(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const choose = (next: RecommendationStatus) => {
    setChoosing(next);
    setTyped(note ?? "");
    setError(null);
  };
  const save = () => {
    if (!choosing) return;
    startTransition(async () => {
      const result = await markRecommendation(id, choosing, typed).catch(() => null);
      const problem = result ? result.error : "That couldn’t be saved. Please try again.";
      startTransition(() => {
        setError(problem ?? null);
        if (!problem) setChoosing(null);
      });
    });
  };

  if (!choosing) {
    return (
      <div className="flex flex-wrap gap-2">
        {(["done", "dropped", "open"] as const)
          .filter((one) => one !== status)
          .map((one) => (
            <button key={one} type="button" onClick={() => choose(one)} className={BUTTON}>
              {BUTTONS[one]}
            </button>
          ))}
      </div>
    );
  }
  return (
    <div>
      <p id={noticeId} className="mb-2 text-xs text-admin-text-2">A note is sent to Claude with the next report, so leave out people’s names and private details.</p>
      <textarea
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        maxLength={MAX_NOTE}
        rows={2}
        aria-label="Note"
        aria-describedby={noticeId}
        placeholder={choosing === "dropped" ? "Why not? (optional)" : choosing === "done" ? "What was done? (optional)" : "A note (optional)"}
        className={`${FIELD} resize-none py-2.5 text-base [field-sizing:content] sm:text-sm`}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" onClick={save} disabled={pending} className={BUTTON}>
          {pending ? "Saving…" : `Save as ${choosing}`}
        </button>
        <button type="button" onClick={() => setChoosing(null)} disabled={pending} className={`${BUTTON} text-admin-text-2`}>
          Cancel
        </button>
        {error && <p role="alert" className="text-sm text-admin-down">{error}</p>}
      </div>
    </div>
  );
}
