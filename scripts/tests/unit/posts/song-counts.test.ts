// The small line under a post's artist saying how many people on Radia picked
// the same song that week and in earlier weeks (src/features/posts/song-counts.ts),
// and where PostCard draws it.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PostCard, type Post } from "@/features/posts/card";
import { songCountLine } from "@/features/posts/song-counts";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement("a", { href, ...rest }, children),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/feed" }));

// A middle dot with a space either side.
const DOT = " · ";

describe("the song count line, on a post from the latest revealed week", () => {
  const line = (thisWeek: number, before: number) => songCountLine({ thisWeek, before }, { latestWeek: true });

  it("says it's the first ever pick when nobody else has picked it, this week or before", () => {
    expect(line(1, 0)).toBe("First ever pick of this song");
  });

  it("says how many picked it this week when it's new to Radia", () => {
    expect(line(2, 0)).toBe(`2 picked this week${DOT}first time on Radia`);
    expect(line(5, 0)).toBe(`5 picked this week${DOT}first time on Radia`);
  });

  it("says it's the only pick this week, with 1 person before", () => {
    expect(line(1, 1)).toBe(`Only pick this week${DOT}1 person before`);
  });

  it("says it's the only pick this week, with several people before", () => {
    expect(line(1, 2)).toBe(`Only pick this week${DOT}2 people before`);
    expect(line(1, 7)).toBe(`Only pick this week${DOT}7 people before`);
  });

  it("says how many picked it this week, with 1 person before", () => {
    expect(line(2, 1)).toBe(`2 picked this week${DOT}1 person before`);
  });

  it("says how many picked it this week, with several people before", () => {
    expect(line(2, 2)).toBe(`2 picked this week${DOT}2 people before`);
    expect(line(4, 3)).toBe(`4 picked this week${DOT}3 people before`);
  });

  it("gives big numbers in full, with no cap or abbreviation", () => {
    expect(line(12, 0)).toBe(`12 picked this week${DOT}first time on Radia`);
    expect(line(12, 250)).toBe(`12 picked this week${DOT}250 people before`);
  });
});

describe("the song count line, on a post from an older week", () => {
  const line = (thisWeek: number, before: number) => songCountLine({ thisWeek, before }, { latestWeek: false });

  it("still says it's the first ever pick of this song", () => {
    expect(line(1, 0)).toBe("First ever pick of this song");
  });

  it("says 'that week', and still 'first time on Radia'", () => {
    expect(line(3, 0)).toBe(`3 picked that week${DOT}first time on Radia`);
  });

  it("says 'Only pick that week', in the singular and the plural", () => {
    expect(line(1, 1)).toBe(`Only pick that week${DOT}1 person before`);
    expect(line(1, 5)).toBe(`Only pick that week${DOT}5 people before`);
  });

  it("says how many picked it that week, in the singular and the plural", () => {
    expect(line(3, 1)).toBe(`3 picked that week${DOT}1 person before`);
    expect(line(3, 2)).toBe(`3 picked that week${DOT}2 people before`);
  });
});

describe("no song count line", () => {
  it("when this week's count is below 1, whatever the rest", () => {
    for (const latestWeek of [true, false]) {
      expect(songCountLine({ thisWeek: 0, before: 0 }, { latestWeek })).toBeNull();
      expect(songCountLine({ thisWeek: 0, before: 3 }, { latestWeek })).toBeNull();
      expect(songCountLine({ thisWeek: -1, before: 2 }, { latestWeek })).toBeNull();
    }
  });
});

const post = (changes: Partial<Post> = {}): Post => ({
  id: "11111111-1111-4111-8111-111111111111",
  authorId: "22222222-2222-4222-8222-222222222222",
  authorName: "Sam",
  authorPhoto: null,
  isYou: false,
  trackName: "HUMBLE.",
  artistName: "Kendrick Lamar",
  albumName: "DAMN.",
  albumArtUrl: null,
  spotifyUrl: "https://open.spotify.com/track/7KXjTSCq5nL1LoYtL7XAwS",
  caption: "On repeat",
  ...changes,
});

const render = (changes: Partial<Post> = {}) => renderToStaticMarkup(createElement(PostCard, { post: post(changes) }));

// Where the artist's <p> ends, and where the action row's Spotify pill starts.
const afterArtist = (markup: string) => markup.indexOf(">Kendrick Lamar</p>") + ">Kendrick Lamar</p>".length;
const actionRow = (markup: string) => markup.indexOf('data-action="spotify"');

describe("a post card's song count line", () => {
  it("is drawn after the artist and before the action row", () => {
    const markup = render({ songCounts: { thisWeek: 3, before: 2, latestWeek: true } });
    const text = `3 picked this week${DOT}2 people before`;
    const at = markup.indexOf(text);
    expect(at).toBeGreaterThan(afterArtist(markup) - 1);
    expect(at).toBeLessThan(actionRow(markup));
    expect(markup.split(text)).toHaveLength(2);
  });

  it("says 'that week' on a post from an older week", () => {
    const markup = render({ songCounts: { thisWeek: 1, before: 1, latestWeek: false } });
    const at = markup.indexOf(`Only pick that week${DOT}1 person before`);
    expect(at).toBeGreaterThan(afterArtist(markup) - 1);
    expect(at).toBeLessThan(actionRow(markup));
    expect(markup).not.toContain("this week");
  });

  it("shows a first ever pick", () => {
    const markup = render({ songCounts: { thisWeek: 1, before: 0, latestWeek: true } });
    const at = markup.indexOf("First ever pick of this song");
    expect(at).toBeGreaterThan(afterArtist(markup) - 1);
    expect(at).toBeLessThan(actionRow(markup));
  });

  it("draws nothing extra without counts, or when they give no line, but the line when they do", () => {
    const without = render();
    expect(without).not.toMatch(/picked|First ever|people before|person before/);
    // Counts that give no line leave the post exactly as it is without them.
    expect(render({ songCounts: { thisWeek: 0, before: 4, latestWeek: true } })).toBe(without);
    expect(render({ songCounts: { thisWeek: 0, before: 0, latestWeek: false } })).toBe(without);
    // Counts that give a line add only that.
    const withLine = render({ songCounts: { thisWeek: 2, before: 0, latestWeek: true } });
    expect(withLine).not.toBe(without);
    expect(withLine).toContain(`2 picked this week${DOT}first time on Radia`);
  });

  it("leaves the title, artist, action row and caption in the same order", () => {
    const markup = render({ songCounts: { thisWeek: 4, before: 1, latestWeek: true } });
    const order = [
      markup.indexOf("<h2"),
      markup.indexOf(">Kendrick Lamar</p>"),
      markup.indexOf(`4 picked this week${DOT}1 person before`),
      actionRow(markup),
      markup.indexOf("data-caption"),
    ];
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
  });
});
