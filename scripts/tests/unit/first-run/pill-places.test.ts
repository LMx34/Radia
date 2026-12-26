// Where the Feed's notifications pill goes (notificationsPillPlaces in
// src/features/first-run/feed-pill-places.ts): after every 5th post, or after
// the last post of a Feed with 1 to 4 posts, and never on an empty Feed.
import { describe, expect, it } from "vitest";
import { notificationsPillPlaces } from "@/features/first-run/feed-pill-places";

describe("notificationsPillPlaces", () => {
  it("gives no pill for an empty Feed", () => {
    expect(notificationsPillPlaces(0)).toEqual([]);
  });

  it("gives no pill for a negative count or one that isn't a whole number", () => {
    for (const odd of [-1, -5, -10, 2.5, 5.5, 0.1, NaN, Infinity, -Infinity]) {
      expect(notificationsPillPlaces(odd), String(odd)).toEqual([]);
    }
  });

  it("puts one pill after the last post of a Feed with 1 to 4 posts", () => {
    expect(notificationsPillPlaces(1)).toEqual([1]);
    expect(notificationsPillPlaces(2)).toEqual([2]);
    expect(notificationsPillPlaces(3)).toEqual([3]);
    expect(notificationsPillPlaces(4)).toEqual([4]);
  });

  it("puts exactly one pill after post 5 of a Feed with 5 posts", () => {
    expect(notificationsPillPlaces(5)).toEqual([5]);
  });

  it("puts a pill only after post 5 for 6 to 9 posts", () => {
    for (const count of [6, 7, 8, 9]) {
      expect(notificationsPillPlaces(count), String(count)).toEqual([5]);
    }
  });

  it("puts pills after posts 5 and 10 of a Feed with 10 posts", () => {
    expect(notificationsPillPlaces(10)).toEqual([5, 10]);
  });

  it("puts a pill after every 5th post of a longer Feed, in order", () => {
    expect(notificationsPillPlaces(16)).toEqual([5, 10, 15]);
    expect(notificationsPillPlaces(20)).toEqual([5, 10, 15, 20]);
    expect(notificationsPillPlaces(49)).toEqual([5, 10, 15, 20, 25, 30, 35, 40, 45]);
  });
});
