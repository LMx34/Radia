// Where the Feed opens when you arrive (src/features/navigation/feed-place.ts):
// your place when coming back, the top for a new reveal, the reveal link or a
// link with no place noted, and the note of your place in sessionStorage.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  FEED_PLACE_KEY,
  clearFeedPlace,
  placeOnArrival,
  readFeedPlace,
  saveFeedPlace,
  type FeedPlace,
} from "@/features/navigation/feed-place";

const WEEK = 7 * 24 * 3_600_000;
const revealAt = Date.parse("2026-12-06T03:00:00Z");
const place: FeedPlace = { revealAt, postId: "post-4", offset: 40 };

function fakeStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, String(value)),
    removeItem: (key: string) => void items.delete(key),
  };
}

describe("where the Feed opens", () => {
  const arrive = (over: Partial<Parameters<typeof placeOnArrival>[0]>) =>
    placeOnArrival({ revealAt, fromRevealLink: false, comingBack: false, byLink: false, saved: place, ...over });

  it("returns to your post for the same reveal, by a link or coming back", () => {
    expect(arrive({})).toEqual(place);
    expect(arrive({ byLink: true })).toEqual(place);
    expect(arrive({ comingBack: true })).toEqual(place);
  });

  it("starts at the top once a new reveal has happened", () => {
    expect(arrive({ revealAt: revealAt + WEEK })).toBe("top");
    expect(arrive({ revealAt: revealAt + WEEK, byLink: true })).toBe("top");
    expect(arrive({ revealAt: revealAt + WEEK, comingBack: true })).toBe("top");
  });

  it("starts at the top from the reveal notification or Home's banner", () => {
    expect(arrive({ fromRevealLink: true })).toBe("top");
    expect(arrive({ fromRevealLink: true, saved: null })).toBe("top");
  });

  it("but Back to the reveal link returns to your post", () => {
    expect(arrive({ fromRevealLink: true, comingBack: true })).toEqual(place);
  });

  // A fresh visit by the bottom bar: Next.js leaves a little scroll from the
  // page before alone, which hid the "Radia" header (Lewis, 15 December 2026).
  it("starts at the top when you tap a link to it with no place noted", () => {
    expect(arrive({ byLink: true, saved: null })).toBe("top");
  });

  it("otherwise leaves you where Radia puts you when there's no place noted (opening Radia on the Feed, or coming back)", () => {
    expect(arrive({ saved: null })).toBe("stay");
    expect(arrive({ comingBack: true, saved: null })).toBe("stay");
    expect(arrive({ fromRevealLink: true, comingBack: true, saved: null })).toBe("stay");
    expect(arrive({ byLink: true, comingBack: true, saved: null })).toBe("stay");
  });
});

describe("the note of your place", () => {
  let storage: ReturnType<typeof fakeStorage>;
  beforeEach(() => {
    storage = fakeStorage();
    vi.stubGlobal("window", { sessionStorage: storage });
  });

  it("saves, reads back and clears", () => {
    expect(readFeedPlace()).toBeNull();
    saveFeedPlace(place);
    expect(readFeedPlace()).toEqual(place);
    clearFeedPlace();
    expect(readFeedPlace()).toBeNull();
  });

  it("ignores a note it can't use", () => {
    for (const bad of [
      "not json",
      "null",
      "42",
      JSON.stringify({ revealAt, postId: "", offset: 0 }),
      JSON.stringify({ revealAt: String(revealAt), postId: "post-4", offset: 0 }),
      JSON.stringify({ revealAt, postId: "post-4" }),
      JSON.stringify({ revealAt, postId: 4, offset: 0 }),
    ]) {
      storage.setItem(FEED_PLACE_KEY, bad);
      expect(readFeedPlace(), bad).toBeNull();
    }
  });

  it("keeps only what it needs", () => {
    storage.setItem(FEED_PLACE_KEY, JSON.stringify({ ...place, extra: "x" }));
    expect(readFeedPlace()).toEqual(place);
  });

  it("carries on quietly when storage isn't available (private browsing)", () => {
    const broken = () => {
      throw new Error("SecurityError");
    };
    vi.stubGlobal("window", { sessionStorage: { getItem: broken, setItem: broken, removeItem: broken } });
    expect(() => saveFeedPlace(place)).not.toThrow();
    expect(() => clearFeedPlace()).not.toThrow();
    expect(readFeedPlace()).toBeNull();
  });
});
