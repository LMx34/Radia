// PostCard and the Open in Spotify pill (src/features/posts/card.tsx): the
// card draws the shared SpotifyPill (src/features/posts/spotify-pill.tsx),
// which records each open, with the post's Spotify address and song, on
// everyone's posts, your own included (every tap counts).
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PostCard, type Post } from "@/features/posts/card";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement("a", { href, ...rest }, children),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/feed" }));
// The shared pill, swapped for a marker showing what it was given.
vi.mock("@/features/posts/spotify-pill", () => ({
  SpotifyPill: ({ href, song }: { href: string; song: string }) =>
    createElement("span", { "data-test-spotify-pill": href, "data-test-song": song }),
}));

const post = (changes: Partial<Post> = {}): Post => ({
  id: "33333333-3333-4333-8333-333333333333",
  authorId: "22222222-2222-4222-8222-222222222222",
  authorName: "Sam",
  authorPhoto: null,
  isYou: false,
  trackName: "HUMBLE.",
  artistName: "Kendrick Lamar",
  albumName: "DAMN.",
  albumArtUrl: null,
  spotifyUrl: "https://open.spotify.com/track/7KXjTSCq5nL1LoYtL7XAwS",
  previewSources: ["https://audio.example/preview.m4a"],
  caption: "On repeat",
  ...changes,
});

const render = (changes: Partial<Post> = {}) => renderToStaticMarkup(createElement(PostCard, { post: post(changes) }));

describe("a post card's Open in Spotify pill", () => {
  it("is the shared SpotifyPill, given the post's Spotify address and song, drawn once", () => {
    const markup = render();
    expect(markup.match(/data-test-spotify-pill=/g)).toHaveLength(1);
    expect(markup).toContain('data-test-spotify-pill="https://open.spotify.com/track/7KXjTSCq5nL1LoYtL7XAwS"');
    expect(markup).toContain('data-test-song="HUMBLE. by Kendrick Lamar"');
  });

  it("leaves no other Open in Spotify link of the card's own", () => {
    const markup = render();
    expect(markup).toContain("data-test-spotify-pill=");
    expect(markup).not.toContain('data-action="spotify"');
    expect(markup).not.toContain("Open in Spotify");
  });

  it("is on your own post too, as every tap counts", () => {
    const markup = render({ isYou: true, spotifyUrl: "https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b" });
    expect(markup.match(/data-test-spotify-pill=/g)).toHaveLength(1);
    expect(markup).toContain('data-test-spotify-pill="https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b"');
  });

  it("sits in the actions row under the song, after the title", () => {
    const markup = render();
    const pill = markup.indexOf("data-test-spotify-pill=");
    expect(pill).toBeGreaterThan(markup.indexOf("HUMBLE.</h2>"));
    expect(pill).toBeGreaterThan(markup.indexOf("</header>"));
  });
});
