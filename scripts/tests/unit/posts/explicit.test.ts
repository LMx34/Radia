// The "E" badge for explicit songs (src/components/explicit-badge.tsx) on a
// post, as the Feed and a post's own page draw it: beside the title when the
// song is explicit, and not at all otherwise.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PostCard, type Post } from "@/features/posts/card";
import { ExplicitBadge } from "@/components/explicit-badge";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement("a", { href, ...rest }, children),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/feed" }));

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
  caption: null,
  ...changes,
});

// The post's title (the h2) as markup.
const title = (changes: Partial<Post>) => /<h2[^>]*>([\s\S]*?)<\/h2>/.exec(renderToStaticMarkup(createElement(PostCard, { post: post(changes) })))?.[1] ?? "";

describe("a post's title", () => {
  it("has the badge when the song is explicit, which screen readers hear as 'Explicit'", () => {
    const markup = title({ explicit: true });
    expect(markup).toContain("HUMBLE.");
    expect(markup).toContain('title="Explicit"');
    expect(markup).toMatch(/<span aria-hidden="true">E<\/span><span class="sr-only">Explicit<\/span>/);
  });

  it("has no badge when it isn't, or when that isn't known", () => {
    for (const explicit of [false, undefined]) {
      const markup = title({ explicit });
      expect(markup).toContain("HUMBLE.");
      expect(markup).not.toContain("Explicit");
    }
  });
});

describe("the badge", () => {
  it("is in the muted lilac of tags and chips, not the bright lilac of buttons", () => {
    const markup = renderToStaticMarkup(createElement(ExplicitBadge));
    expect(markup).toContain("bg-lilac-tint");
    expect(markup).toContain("text-lilac-tint-text");
    expect(markup).not.toMatch(/bg-lilac[ "]/);
  });
});
