// Stub for /feature suggestion-requested: replaced by the implementation.
import type { Suggestion } from "./load";

export type SuggestionRow = { person: Suggestion; status: "suggested" | "requested" | "friends" };

export type SuggestionQueue = { rows: SuggestionRow[]; spares: Suggestion[] };

// Stub for /feature suggestion-requested: replaced by the implementation.
export function startQueue(suggestions: Suggestion[], shown?: number): SuggestionQueue {
  void suggestions;
  void shown;
  return { rows: [], spares: [] };
}

// Stub for /feature suggestion-requested: replaced by the implementation.
export function markRequested(queue: SuggestionQueue, id: string, relation: "sent" | "friend"): SuggestionQueue {
  void queue;
  void id;
  void relation;
  return { rows: [], spares: [] };
}

// Stub for /feature suggestion-requested: replaced by the implementation.
export function clearRow(queue: SuggestionQueue, id: string): SuggestionQueue {
  void queue;
  void id;
  return { rows: [], spares: [] };
}

// Stub for /feature suggestion-requested: replaced by the implementation.
export function restoreRow(queue: SuggestionQueue, person: Suggestion, index: number): SuggestionQueue {
  void queue;
  void person;
  void index;
  return { rows: [], spares: [] };
}
