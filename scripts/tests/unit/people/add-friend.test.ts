// "+ Add" beside someone who isn't your friend, in likes, golden records and
// comments (src/features/reactions/not-friend.tsx): what it says at each step.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// What the button's last press came back with, if it's been pressed.
let answer: { relation: string; error?: string } | null = null;
vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return { ...react, useActionState: (_: unknown, first: unknown) => [answer ?? first, () => {}, false] };
});
vi.mock("@/features/people/send-friend-request", () => ({ sendFriendRequest: vi.fn() }));

const { AddFriend } = await import("@/features/reactions/not-friend");

type Relation = "none" | "sent" | "received" | "friend";
const show = (relation?: Relation) =>
  renderToStaticMarkup(createElement(AddFriend, { person: { id: "p1", name: "Sam", photo: null, relation } as never }));

beforeEach(() => void (answer = null));

describe("+ Add", () => {
  it("offers to send a friend request", () => {
    const html = show("none");
    expect(html).toContain("+ Add");
    expect(html).toContain(" Sam as a friend");
    expect(html).toContain('name="personId" value="p1"');
    expect(html).toContain('name="step" value="ask"');
  });

  it("offers to accept when they've already asked you", () => {
    const html = show("received");
    expect(html).toContain("Accept");
    expect(html).toContain('name="step" value="accept"');
    expect(html).not.toContain("+ Add");
  });

  it("says Requested, with no button, once it's sent", () => {
    answer = { relation: "sent" };
    const html = show("none");
    expect(html).toContain("Requested");
    expect(html).not.toContain("<button");
  });

  it("says Friends, with no button, once they're accepted", () => {
    answer = { relation: "friend" };
    const html = show("received");
    expect(html).toContain("Friends");
    expect(html).not.toContain("<button");
  });

  it("keeps the button and says so when it couldn't be sent", () => {
    answer = { relation: "none", error: "That didn’t work. Please try again." };
    const html = show("none");
    expect(html).toContain("+ Add");
    expect(html).toContain("Didn’t send. Try again.");
  });
});
