"use client";

import { useState, useTransition } from "react";
import { ConfirmSheet } from "@/components/confirm-sheet";
import { typedLimit } from "@/lib/text-length";
import { confirmMixPrompt, saveMixDraft, unconfirmMixPrompt } from "./actions";
import { describeMixDate } from "./mix";
import {
  describeMixMoment,
  hasOpened,
  MAX_MIX_PROMPT_LENGTH,
  mixScheduleStatus,
  type MixScheduleStatus,
  type MixScheduleWeek,
} from "./mix-schedule";
import { FIELD, TABLE, TD, TH } from "./ui";

const STATUS: Record<MixScheduleStatus, { label: string; dot: string }> = {
  draft: { label: "Draft", dot: "bg-admin-warning" },
  confirmed: { label: "Confirmed", dot: "bg-admin-accent" },
  live: { label: "Live", dot: "bg-admin-good" },
  closed: { label: "Closed", dot: "bg-admin-axis" },
  missed: { label: "Missed", dot: "bg-admin-critical" },
};

const BUTTON =
  "min-h-11 rounded-md border px-3 text-sm font-semibold whitespace-nowrap transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-admin-accent disabled:cursor-not-allowed disabled:opacity-50";
const QUIET_BUTTON = `${BUTTON} border-admin-border text-admin-text enabled:hover:border-admin-axis enabled:hover:bg-admin-raised`;
const MAIN_BUTTON = `${BUTTON} border-admin-accent bg-admin-accent text-admin-canvas enabled:hover:brightness-110`;

type Change = () => Promise<{ error?: string }>;

// The Midweek Mix's prompt schedule: this week and the next 8. The dates are
// fixed; admins write each week's prompt and confirm it. `now` is when the
// page was drawn, and the database has the last word on what's still allowed.
export function MixScheduleTable({ weeks, now }: { weeks: MixScheduleWeek[]; now: number }) {
  return (
    // "relative" keeps the hidden "Actions" heading inside the scrolling part, or
    // it would make the whole page wider on a phone.
    <div className="relative overflow-x-auto">
      <table className={TABLE}>
        <thead>
          <tr>
            <th scope="col" className={TH}>Release date</th>
            <th scope="col" className={TH}>Close date</th>
            <th scope="col" className={`${TH} text-left`}>Prompt</th>
            <th scope="col" className={TH}>Status</th>
            <th scope="col" className={TH}><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <WeekRow key={week.opensOn} week={week} now={now} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function WeekRow({ week, now }: { week: MixScheduleWeek; now: number }) {
  const saved = week.prompt ?? "";
  // What's been typed but not saved, or null. Kept apart from the saved words,
  // so another row's save (which fetches the page again) never loses it.
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [asking, setAsking] = useState(false);
  const [pending, startTransition] = useTransition();
  const words = typed ?? saved;
  const status = mixScheduleStatus(week, now);
  const { label, dot } = STATUS[status];

  // Makes one change. The typed words are let go only once it has worked,
  // together with the page's new state arriving.
  async function change(action: Change) {
    setError(undefined);
    // A rejection means it never reached the server (no connection, say).
    const result = await action().catch(() => ({ error: "That didn’t save. Check your connection and try again." }));
    startTransition(() => {
      if (result?.error) setError(result.error);
      else setTyped(null);
    });
  }
  const run = (action: Change) => startTransition(() => change(action));
  const confirm = () => confirmMixPrompt(week.opensOn, words);

  return (
    <tr>
      <th scope="row" className={`${TD} font-medium whitespace-nowrap`}>{describeMixMoment(week.opensAt)}</th>
      <td className={`${TD} whitespace-nowrap`}>{describeMixMoment(week.closesAt)}</td>
      <td className={`${TD} w-full min-w-72 text-left`}>
        {status === "draft" ? (
          <textarea
            aria-label={`Prompt for ${describeMixDate(week.opensOn)}`}
            value={words}
            onChange={(event) => setTyped(event.target.value)}
            readOnly={pending}
            rows={2}
            maxLength={typedLimit(MAX_MIX_PROMPT_LENGTH)}
            placeholder="Write a prompt"
            className={`${FIELD} block resize-none py-2`}
          />
        ) : (
          saved || <span className="text-admin-text-2">No prompt</span>
        )}
        {error && <p role="alert" className="mt-1 text-xs text-admin-down">{error}</p>}
      </td>
      <td className={TD}>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span aria-hidden="true" className={`size-2 rounded-full ${dot}`} />
          {label}
        </span>
      </td>
      <td className={TD}>
        {status === "draft" && (
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={pending || words === saved}
              onClick={() => run(() => saveMixDraft(week.opensOn, words))}
              className={QUIET_BUTTON}
            >
              Save draft
            </button>
            <button
              type="button"
              disabled={pending || !words.trim()}
              // By the clock now, not when the page was drawn: it may have
              // been open since before the week's Tuesday.
              onClick={() => (hasOpened(week, Date.now()) ? setAsking(true) : run(confirm))}
              className={MAIN_BUTTON}
            >
              Confirm
            </button>
          </div>
        )}
        {status === "confirmed" && (
          <div className="flex justify-end">
            <button type="button" disabled={pending} onClick={() => run(() => unconfirmMixPrompt(week.opensOn))} className={QUIET_BUTTON}>
              Back to draft
            </button>
          </div>
        )}
        {asking && (
          <ConfirmSheet
            title="Open this week’s mix now?"
            message="It opens for everyone straight away, and this can’t be undone."
            confirmLabel="Confirm and open"
            onConfirm={() => change(confirm)}
            onClose={() => setAsking(false)}
          />
        )}
      </td>
    </tr>
  );
}
