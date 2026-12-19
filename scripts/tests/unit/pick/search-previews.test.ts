// Listening before you pick: the song picker's search results each have a
// preview button beside them (SongResults with `previews`), looked up through
// /api/previews/song/[id] (Apple's, then Deezer's). The Midweek Mix's results
// (no `previews`) stay as they were.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SongResults, type SongSearch } from "@/features/pick/search";
import { previewProvider, songPreviewSources } from "@/features/pick/preview-button";
import type { SongSummary } from "@/lib/music/service";

const song = (n: number): SongSummary => ({
  id: `Track${n}`,
  title: `Song ${n}`,
  artists: "Artist",
  album: "Album",
  coverSmallUrl: null,
  explicit: false,
});

const search: SongSearch = {
  query: "song",
  changeQuery: () => {},
  searchNow: () => {},
  tracks: [song(1), song(2)],
  upToDate: true,
  status: "",
};

function results(props: { previews?: boolean; selectedId?: string | null }) {
  return renderToStaticMarkup(createElement(SongResults, { search, onChoose: () => {}, ...props }));
}

describe("the song picker's search results", () => {
  it("have a preview button beside each song, not inside its choose button", () => {
    const markup = results({ previews: true });
    expect(markup).toContain('aria-label="Play a 30-second preview of Song 1 by Artist"');
    expect(markup).toContain('aria-label="Play a 30-second preview of Song 2 by Artist"');
    // Each row's choose button closes before its preview button starts.
    for (const row of markup.split("<li").slice(1)) {
      const choose = row.indexOf("</button>");
      expect(choose).toBeGreaterThan(-1);
      expect(row.indexOf("Play a 30-second preview")).toBeGreaterThan(choose);
    }
  });

  it("download nothing until a preview is tapped", () => {
    expect(results({ previews: true })).not.toMatch(/<audio[^>]*\bsrc=/);
  });

  it("have no preview buttons without `previews` (the Midweek Mix)", () => {
    expect(results({})).not.toContain("preview");
    expect(results({ selectedId: "Track1" })).not.toContain("preview");
  });
});

describe("a search result's preview addresses", () => {
  it("try Apple's first, then Deezer's, and are timed under the right service", () => {
    const sources = songPreviewSources("3n3Ppam7vgaVa1iaRUc9Lp");
    expect(sources).toEqual([
      "/api/previews/song/3n3Ppam7vgaVa1iaRUc9Lp?from=itunes",
      "/api/previews/song/3n3Ppam7vgaVa1iaRUc9Lp?from=deezer",
    ]);
    expect(sources.map(previewProvider)).toEqual(["itunes", "deezer"]);
    expect(previewProvider("/api/previews/deezer/3135556")).toBe("deezer");
    expect(previewProvider("https://audio-ssl.itunes.apple.com/x.m4a")).toBe("itunes");
  });
});
