// The "People you might know" list for one page view: the rows on show and
// the spares waiting behind them, in order. "Add friend" turns a row into
// "Requested ✓" (or "Friends ✓"); clearing a row brings the next spare into
// its place. Pure, so the list can keep its own state while the page's data
// refreshes underneath it.
import type { Suggestion } from "./load";

export type SuggestionRow = { person: Suggestion; status: "suggested" | "requested" | "friends" };

export type SuggestionQueue = { rows: SuggestionRow[]; spares: Suggestion[] };

// How many rows are on show at once (SUGGESTION_COUNT in load.ts, which this
// file can't import).
const SHOWN = 5;

export function startQueue(suggestions: Suggestion[], shown = SHOWN): SuggestionQueue {
  return {
    rows: suggestions.slice(0, shown).map((person) => ({ person, status: "suggested" })),
    spares: suggestions.slice(shown),
  };
}

export function markRequested(queue: SuggestionQueue, id: string, relation: "sent" | "friend"): SuggestionQueue {
  if (!queue.rows.some((row) => row.person.id === id)) return queue;
  const status = relation === "friend" ? "friends" : "requested";
  return {
    rows: queue.rows.map((row) => (row.person.id === id ? { ...row, status } : row)),
    spares: [...queue.spares],
  };
}

// Takes the row off the list. The first spare, if any, takes its place.
export function clearRow(queue: SuggestionQueue, id: string): SuggestionQueue {
  const index = queue.rows.findIndex((row) => row.person.id === id);
  if (index === -1) return queue;
  const rows = [...queue.rows];
  const [next, ...spares] = queue.spares;
  if (next) rows.splice(index, 1, { person: next, status: "suggested" });
  else rows.splice(index, 1);
  return { rows, spares };
}

// Undoes clearRow for someone whose hiding failed: they go back at `index`,
// and the spare that took their place (when the list was full, so one did)
// goes back to the front of the spares. If that spare has already been
// asked ("Requested ✓"), it stays on show, next to them.
export function restoreRow(queue: SuggestionQueue, person: Suggestion, index: number): SuggestionQueue {
  if (queue.rows.some((row) => row.person.id === person.id)) return queue;
  const rows = [...queue.rows];
  const spares = [...queue.spares];
  const at = Math.max(0, Math.min(index, rows.length));
  const restored: SuggestionRow = { person, status: "suggested" };
  if (rows.length >= SHOWN && at < rows.length && rows[at].status === "suggested") {
    const [replaced] = rows.splice(at, 1, restored);
    spares.unshift(replaced.person);
  } else {
    rows.splice(at, 0, restored);
  }
  return { rows, spares };
}
