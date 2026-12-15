// The song search's status line ("Keep typing…", "Searching…", no songs,
// search not working), shared by the song picker and the Midweek Mix
// (SongSearchBox in src/features/pick/search.tsx).
// - As it always was: a visible line that keeps its room, so nothing jumps.
// - `quiet` (the Midweek Mix on a phone): while results are showing, the line
//   is only read out to screen readers and an 8px gap takes its place, so the
//   results sit right under the box. With the keyboard up, the line took half
//   a result's room (Lewis, 15 December 2026).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SongSearchBox, type SongSearch } from "@/features/pick/search";
import type { SongSummary } from "@/lib/music/service";

const song = (n: number): SongSummary => ({
  id: `T${n}`,
  title: `Song ${n}`,
  artists: "Artist",
  album: "Album",
  coverSmallUrl: null,
  explicit: false,
});

const search = (changes: Partial<SongSearch>): SongSearch => ({
  query: "olivia",
  changeQuery: () => {},
  searchNow: () => {},
  tracks: [],
  upToDate: false,
  status: "",
  ...changes,
});

// The live status line (its classes and words), and what follows it.
function statusLine(changes: Partial<SongSearch>, quiet?: boolean) {
  const markup = renderToStaticMarkup(createElement(SongSearchBox, { search: search(changes), id: "s", label: "Search", quiet }));
  const match = markup.match(/<p aria-live="polite"(?: class="([^"]*)")?>([\s\S]*?)<\/p>([\s\S]*)$/);
  return {
    classes: (match?.[1] ?? "").split(/\s+/).filter(Boolean),
    text: (match?.[2] ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
    after: match?.[3] ?? "",
  };
}

const NO_RESULTS = [
  ["Keep typing…", { query: "o", status: "Keep typing…" }],
  ["Searching…", { status: "Searching…" }],
  ["No songs found. Try different words.", { upToDate: true, status: "No songs found. Try different words." }],
  ["Search isn’t working right now. Please try again.", { upToDate: true, status: "Search isn’t working right now. Please try again." }],
] as const;

describe("the search's status line, as it always was (the picker, and the Midweek Mix on a computer)", () => {
  it.each(NO_RESULTS)("shows \"%s\" while there are no results, keeping its room", (words, changes) => {
    const line = statusLine(changes);
    expect(line.text).toBe(words);
    expect(line.classes).toEqual(expect.arrayContaining(["mt-3", "min-h-5"]));
  });

  it("stays visible while results are showing", () => {
    const done = statusLine({ tracks: [song(1), song(2)], upToDate: true });
    expect(done.classes).not.toContain("sr-only");
    expect(done.classes).toEqual(expect.arrayContaining(["mt-3", "min-h-5"]));
    expect(done.text).toBe("2 songs found.");
    const loading = statusLine({ tracks: [song(1)], upToDate: false, status: "Searching…" });
    expect(loading.classes).not.toContain("sr-only");
    expect(loading.text).toBe("Searching…");
  });
});

describe("the search's status line, quiet (the Midweek Mix on a phone)", () => {
  it.each(NO_RESULTS)("still shows \"%s\" while there are no results", (words, changes) => {
    const line = statusLine(changes, true);
    expect(line.text).toBe(words);
    expect(line.classes).not.toContain("sr-only");
    expect(line.classes).toContain("min-h-5");
  });

  it("is only read out while results are showing, still saying how many were found, with an 8px gap in its place", () => {
    const line = statusLine({ tracks: [song(1), song(2), song(3)], upToDate: true }, true);
    expect(line.classes).toContain("sr-only");
    expect(line.classes).not.toContain("min-h-5");
    expect(line.text).toBe("3 songs found.");
    expect(line.after).toMatch(/^<div aria-hidden="true" class="h-2"><\/div>$/);
  });

  it("is only read out while new results are on their way over the old ones (which are dimmed)", () => {
    const line = statusLine({ tracks: [song(1)], upToDate: false, status: "Searching…" }, true);
    expect(line.classes).toContain("sr-only");
    expect(line.text).toBe("Searching…");
  });
});
