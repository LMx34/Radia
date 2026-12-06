// Where the Feed opens when you arrive (src/features/navigation/feed-place.ts):
// your place when coming back, the top for a new reveal or the reveal link,
// and the note of your place in sessionStorage.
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
  it("returns to your post for the same reveal", () => {
    expect(placeOnArrival({ revealAt, fromRevealLink: false, comingBack: false, saved: place })).toEqual(place);
    expect(placeOnArrival({ revealAt, fromRevealLink: false, comingBack: true, saved: place })).toEqual(place);
  });

  it("starts at the top once a new reveal has happened", () => {
    expect(placeOnArrival({ revealAt: revealAt + WEEK, fromRevealLink: false, comingBack: false, saved: place })).toBe("top");
    expect(placeOnArrival({ revealAt: revealAt + WEEK, fromRevealLink: false, comingBack: true, saved: place })).toBe("top");
  });

  it("starts at the top from the reveal notification or Home's banner", () => {
    expect(placeOnArrival({ revealAt, fromRevealLink: true, comingBack: false, saved: place })).toBe("top");
    expect(placeOnArrival({ revealAt, fromRevealLink: true, comingBack: false, saved: null })).toBe("top");
  });

  it("but Back to the reveal link returns to your post", () => {
    expect(placeOnArrival({ revealAt, fromRevealLink: true, comingBack: true, saved: place })).toEqual(place);
  });

  it("leaves you where Radia puts you when there's no place noted", () => {
    expect(placeOnArrival({ revealAt, fromRevealLink: false, comingBack: false, saved: null })).toBe("stay");
    expect(placeOnArrival({ revealAt, fromRevealLink: true, comingBack: true, saved: null })).toBe("stay");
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
