// Whether the Feed's reveal is playing (src/features/reveal/playing.ts), for
// the Midweek Mix bar, which steps aside while it does: "playing" while posts
// unveil; "finished" once they all have but the page is scrolled down (so the
// bar never appears above you mid-read); "over" once you're back at the top,
// which sticks for that reveal until it's replayed, or when there's nothing
// to reveal. null while nothing on the page has said (then the address
// decides), including once a reveal has left the page.
import { beforeEach, describe, expect, it, vi } from "vitest";

const REVEAL = Date.parse("2026-12-13T03:00:00Z");
const NEXT_REVEAL = REVEAL + 7 * 24 * 3_600_000;

// A pretend window: where it's scrolled to, and its scroll listeners.
function fakeWindow() {
  const listeners = new Set<() => void>();
  return {
    scrollY: 0,
    addEventListener: (type: string, listener: () => void) => type === "scroll" && listeners.add(listener),
    removeEventListener: (type: string, listener: () => void) => type === "scroll" && listeners.delete(listener),
    scrollTo(y: number) {
      this.scrollY = y;
      for (const listener of [...listeners]) listener();
    },
    listening: () => listeners.size,
  };
}

let win: ReturnType<typeof fakeWindow>;
let playing: typeof import("@/features/reveal/playing");

beforeEach(async () => {
  win = fakeWindow();
  vi.stubGlobal("window", win);
  vi.resetModules(); // a fresh page each time
  playing = await import("@/features/reveal/playing");
});

describe("the reveal's state", () => {
  it("is null until something on the page says", () => {
    expect(playing.readRevealPlaying()).toBeNull();
  });

  it("is null again once the reveal has left the page, so the next page never inherits it", () => {
    playing.setRevealPlaying(REVEAL, "finished"); // at the top: over
    expect(playing.readRevealPlaying()).toBe("over");
    playing.setRevealPlaying(REVEAL, null);
    expect(playing.readRevealPlaying()).toBeNull();
  });

  it("is \"over\" for a Feed with nothing to reveal, and null once it has gone", () => {
    playing.setNothingToReveal(true);
    expect(playing.readRevealPlaying()).toBe("over");
    playing.setNothingToReveal(false);
    expect(playing.readRevealPlaying()).toBeNull();
  });

  it("is \"playing\" while posts unveil", () => {
    playing.setRevealPlaying(REVEAL, "playing");
    expect(playing.readRevealPlaying()).toBe("playing");
  });

  it("is \"over\" straight away when it finishes with the page at the top", () => {
    playing.setRevealPlaying(REVEAL, "playing");
    playing.setRevealPlaying(REVEAL, "finished");
    expect(playing.readRevealPlaying()).toBe("over");
    expect(win.listening()).toBe(0);
  });

  it("waits for the top when it finishes with the page scrolled down", () => {
    win.scrollY = 1200;
    playing.setRevealPlaying(REVEAL, "playing");
    playing.setRevealPlaying(REVEAL, "finished");
    expect(playing.readRevealPlaying()).toBe("finished");

    win.scrollTo(400);
    expect(playing.readRevealPlaying()).toBe("finished");

    win.scrollTo(0);
    expect(playing.readRevealPlaying()).toBe("over");
    expect(win.listening()).toBe(0);
  });

  it("stays \"over\" for that reveal once you've been at the top, even scrolled down and coming back", () => {
    playing.setRevealPlaying(REVEAL, "finished"); // at the top
    win.scrollY = 900;
    // Leaving the Feed and coming back to it: the sequence leaves the page,
    // then says it's finished again.
    playing.setRevealPlaying(REVEAL, null);
    playing.setRevealPlaying(REVEAL, "finished");
    expect(playing.readRevealPlaying()).toBe("over");
  });

  it("waits again for a different reveal", () => {
    playing.setRevealPlaying(REVEAL, "finished"); // at the top
    win.scrollY = 900;
    playing.setRevealPlaying(NEXT_REVEAL, "finished");
    expect(playing.readRevealPlaying()).toBe("finished");
  });

  it("starts over when the reveal is replayed", () => {
    playing.setRevealPlaying(REVEAL, "finished"); // at the top
    win.scrollY = 900;
    playing.setRevealPlaying(REVEAL, "playing");
    expect(playing.readRevealPlaying()).toBe("playing");
    playing.setRevealPlaying(REVEAL, "finished");
    expect(playing.readRevealPlaying()).toBe("finished");
  });

  it("stops waiting for the top when the sequence goes away", () => {
    win.scrollY = 900;
    playing.setRevealPlaying(REVEAL, "finished");
    playing.setRevealPlaying(REVEAL, null);
    expect(playing.readRevealPlaying()).toBeNull();
    expect(win.listening()).toBe(0);
    win.scrollTo(0);
    expect(playing.readRevealPlaying()).toBeNull();
  });
});
