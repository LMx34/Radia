// The song search's status line ("Keep typing…", "Searching…", no songs,
// search not working), shared by the song picker and the Midweek Mix
// (SongSearchBox in src/features/pick/search.tsx). While results are showing
// it's only read out to screen readers, so the results sit right under the
// box: on a phone with the keyboard up, the empty line took the room of
// half a result (Lewis, 15 December 2026).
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

// The live status line: its classes and the words in it.
function statusLine(changes: Partial<SongSearch>) {
  const markup = renderToStaticMarkup(createElement(SongSearchBox, { search: search(changes), id: "s", label: "Search" }));
  const match = markup.match(/<p aria-live="polite"(?: class="([^"]*)")?>([\s\S]*?)<\/p>/);
  return { classes: (match?.[1] ?? "").split(/\s+/).filter(Boolean), text: (match?.[2] ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() };
}

describe("the search's status line", () => {
  it.each([
    ["Keep typing…", { query: "o", status: "Keep typing…" }],
    ["Searching…", { status: "Searching…" }],
    ["No songs found. Try different words.", { upToDate: true, status: "No songs found. Try different words." }],
    ["Search isn’t working right now. Please try again.", { upToDate: true, status: "Search isn’t working right now. Please try again." }],
  ] as const)("shows \"%s\" while there are no results", (words, changes) => {
    const line = statusLine(changes);
    expect(line.text).toBe(words);
    expect(line.classes).not.toContain("sr-only");
    expect(line.classes).toContain("min-h-5"); // keeps its room, so nothing jumps as it changes
  });

  it("is only read out while results are showing, still saying how many were found", () => {
    const line = statusLine({ tracks: [song(1), song(2), song(3)], upToDate: true });
    expect(line.classes).toContain("sr-only");
    expect(line.classes).not.toContain("min-h-5");
    expect(line.text).toBe("3 songs found.");
  });

  it("is only read out while new results are on their way over the old ones (which are dimmed)", () => {
    const line = statusLine({ tracks: [song(1)], upToDate: false, status: "Searching…" });
    expect(line.classes).toContain("sr-only");
    expect(line.text).toBe("Searching…");
  });
});
