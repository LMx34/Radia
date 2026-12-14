// The "People you might know" list for one page view
// (src/features/suggestions/queue.ts): up to 10 suggestions loaded, the first
// 5 shown and the rest kept as spares, in order. "Add friend" turns a row into
// "Requested ✓" (or "Friends ✓"), and clearing a row brings the next spare
// into the same place. A failed hide is undone with restoreRow.
import { describe, expect, it } from "vitest";
import type { Suggestion } from "@/features/suggestions/load";
import {
  clearRow,
  markRequested,
  restoreRow,
  startQueue,
  type SuggestionQueue,
  type SuggestionRow,
} from "@/features/suggestions/queue";

function person(letter: string, mutualCount = 0): Suggestion {
  return {
    id: `${letter.repeat(8)}-${letter.repeat(4)}-4${letter.repeat(3)}-8${letter.repeat(3)}-${letter.repeat(12)}`,
    name: `Person ${letter.toUpperCase()}`,
    photo: null,
    mutualCount,
    connected: false,
  };
}

const [A, B, C, D, E, F, G, H, I, J, K, L] = "abcdefghijkl".split("").map((letter) => person(letter));
const TEN = [A, B, C, D, E, F, G, H, I, J];

const suggested = (who: Suggestion): SuggestionRow => ({ person: who, status: "suggested" });
const requested = (who: Suggestion): SuggestionRow => ({ person: who, status: "requested" });
const friends = (who: Suggestion): SuggestionRow => ({ person: who, status: "friends" });

// A page view's list, built by hand (so these tests don't depend on startQueue).
const fullQueue = (): SuggestionQueue => ({
  rows: [A, B, C, D, E].map(suggested),
  spares: [F, G, H, I, J],
});

const ids = (queue: SuggestionQueue) => ({
  rows: queue.rows.map((row) => row.person.id),
  spares: queue.spares.map((spare) => spare.id),
});

const UNKNOWN = "99999999-9999-4999-8999-999999999999";

describe("starting a page view's list", () => {
  it("shows the first 5 of 10 suggestions, best first, and keeps the other 5 as spares, in order", () => {
    expect(startQueue(TEN)).toEqual({
      rows: [A, B, C, D, E].map(suggested),
      spares: [F, G, H, I, J],
    });
  });

  it("shows every suggestion, with no spares, when there are fewer than 5 (and nothing when there are none)", () => {
    expect(startQueue([A, B, C])).toEqual({ rows: [A, B, C].map(suggested), spares: [] });
    expect(startQueue([A, B, C, D, E])).toEqual({ rows: [A, B, C, D, E].map(suggested), spares: [] });
    expect(startQueue([])).toEqual({ rows: [], spares: [] });
  });

  it("keeps every suggestion beyond the first 5 as a spare when there are more than 10", () => {
    expect(startQueue([...TEN, K, L])).toEqual({
      rows: [A, B, C, D, E].map(suggested),
      spares: [F, G, H, I, J, K, L],
    });
  });

  it("shows the number asked for, when one is given", () => {
    expect(startQueue(TEN, 3)).toEqual({ rows: [A, B, C].map(suggested), spares: [D, E, F, G, H, I, J] });
  });

  it("doesn't change the list it was given", () => {
    const given = [...TEN];
    const copy = structuredClone(given);
    const queue = startQueue(given);
    expect(queue.rows).toHaveLength(5);
    expect(given).toEqual(copy);
  });
});

describe("marking a row as requested", () => {
  it("turns the row into \"Requested ✓\" when the request was sent, in the same place", () => {
    expect(markRequested(fullQueue(), C.id, "sent")).toEqual({
      rows: [suggested(A), suggested(B), requested(C), suggested(D), suggested(E)],
      spares: [F, G, H, I, J],
    });
  });

  it("turns the row into \"Friends ✓\" when the tap made you friends", () => {
    expect(markRequested(fullQueue(), A.id, "friend")).toEqual({
      rows: [friends(A), suggested(B), suggested(C), suggested(D), suggested(E)],
      spares: [F, G, H, I, J],
    });
  });

  it("keeps the person's name, photo and mutual friends on the row", () => {
    const withMutuals = person("m", 4);
    const queue: SuggestionQueue = { rows: [suggested(withMutuals)], spares: [] };
    expect(markRequested(queue, withMutuals.id, "sent").rows).toEqual([{ person: withMutuals, status: "requested" }]);
  });

  it("ignores an id that isn't on the list", () => {
    expect(markRequested(fullQueue(), UNKNOWN, "sent")).toEqual(fullQueue());
  });

  it("gives a new list, leaving the one it was given unchanged", () => {
    const queue = fullQueue();
    const result = markRequested(queue, B.id, "sent");
    expect(result.rows[1]).toEqual(requested(B));
    expect(result).not.toBe(queue);
    expect(queue).toEqual(fullQueue());
  });
});

describe("clearing a row", () => {
  it("puts the first spare in its place, as a suggestion, and the rest of the spares move up", () => {
    expect(clearRow(fullQueue(), B.id)).toEqual({
      rows: [suggested(A), suggested(F), suggested(C), suggested(D), suggested(E)],
      spares: [G, H, I, J],
    });
  });

  it("clears a \"Requested ✓\" row the same way, keeping the other rows as they were", () => {
    const queue: SuggestionQueue = {
      rows: [suggested(A), requested(B), friends(C), suggested(D), suggested(E)],
      spares: [F, G],
    };
    expect(clearRow(queue, B.id)).toEqual({
      rows: [suggested(A), suggested(F), friends(C), suggested(D), suggested(E)],
      spares: [G],
    });
  });

  it("just removes the row, and the rows below move up, when there are no spares left", () => {
    const queue: SuggestionQueue = { rows: [suggested(A), requested(B), suggested(C)], spares: [] };
    expect(clearRow(queue, B.id)).toEqual({ rows: [suggested(A), suggested(C)], spares: [] });
    // ...down to an empty list once the last row is cleared.
    expect(clearRow({ rows: [requested(A)], spares: [] }, A.id)).toEqual({ rows: [], spares: [] });
  });

  it("brings in the spares in order when several rows are cleared one after another, never showing anyone twice", () => {
    let queue = fullQueue();
    queue = markRequested(queue, A.id, "sent");
    queue = markRequested(queue, D.id, "sent");
    queue = clearRow(queue, A.id);
    queue = clearRow(queue, D.id);
    queue = clearRow(queue, C.id);
    expect(ids(queue)).toEqual({
      rows: [F.id, B.id, H.id, G.id, E.id],
      spares: [I.id, J.id],
    });
    const everyone = [...ids(queue).rows, ...ids(queue).spares];
    expect(new Set(everyone).size).toBe(everyone.length);
  });

  it("goes on shortening the list once the spares run out, still with nobody twice", () => {
    let queue: SuggestionQueue = { rows: [A, B, C, D, E].map(suggested), spares: [F, G] };
    for (const who of [A, B, C]) queue = clearRow(queue, who.id);
    expect(ids(queue)).toEqual({ rows: [F.id, G.id, D.id, E.id], spares: [] });
    queue = clearRow(queue, G.id);
    expect(ids(queue)).toEqual({ rows: [F.id, D.id, E.id], spares: [] });
  });

  it("ignores an id that isn't on the list", () => {
    expect(clearRow(fullQueue(), UNKNOWN)).toEqual(fullQueue());
  });

  it("gives a new list, leaving the one it was given unchanged", () => {
    const queue = fullQueue();
    const result = clearRow(queue, A.id);
    expect(result.rows[0]).toEqual(suggested(F));
    expect(result).not.toBe(queue);
    expect(queue).toEqual(fullQueue());
  });
});

describe("bringing back a row whose hiding failed", () => {
  it("puts the person back in their old place, and the spare that replaced them back at the front of the spares", () => {
    const cleared = clearRow(fullQueue(), C.id);
    expect(restoreRow(cleared, C, 2)).toEqual(fullQueue());
  });

  it("puts the person back where they were when no spare had replaced them", () => {
    const queue: SuggestionQueue = { rows: [suggested(A), suggested(B), suggested(C)], spares: [] };
    const cleared = clearRow(queue, B.id);
    expect(restoreRow(cleared, B, 1)).toEqual(queue);
  });

  it("undoes the right row when another row was cleared in between", () => {
    let queue = fullQueue();
    queue = clearRow(queue, B.id); // F takes B's place
    queue = clearRow(queue, D.id); // G takes D's place
    expect(ids(restoreRow(queue, B, 1))).toEqual({
      rows: [A.id, B.id, C.id, G.id, E.id],
      spares: [F.id, H.id, I.id, J.id],
    });
  });

  it("gives a new list, leaving the one it was given unchanged", () => {
    const queue = clearRow(fullQueue(), B.id);
    const copy = structuredClone(queue);
    const result = restoreRow(queue, B, 1);
    expect(result.rows.map((row) => row.person.id)).toEqual([A.id, B.id, C.id, D.id, E.id]);
    expect(result).not.toBe(queue);
    expect(queue).toEqual(copy);
  });
});
