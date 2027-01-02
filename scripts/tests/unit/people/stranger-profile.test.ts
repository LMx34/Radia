// The profile of someone you're not connected to (src/app/(app)/people/[id]):
// their name, photo, mutual friends, the friend-request buttons and "You'll
// see each other's songs once you're friends", and nothing else about them.
// Drawn for real from a pretend database (../reactions/database.ts), which
// holds back what the real one does: a stranger's profile row can't be read,
// and people_cards() gives their name, photo and link to you.
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { all, parse, wordsOf, type Node } from "../admin/outline";
import { database } from "../reactions/database";
import { ALEX, CASEY, COVER, minutesAgo, NOW, RILEY, SAM, YOU } from "../reactions/people";
import { signIn } from "../support/user";

vi.mock("@/lib/supabase/server", () => import("../reactions/database"));
vi.mock("next/link", async () => ({ default: (await import("../reactions/stand-ins")).Link }));
vi.mock("next/image", async () => ({ default: (await import("../reactions/stand-ins")).Picture }));
vi.mock("next/navigation", async () => (await import("../reactions/stand-ins")).navigation);

const { default: ProfilePage } = await import("@/app/(app)/people/[id]/page");

type Person = { id: string; name: string; photo: string | null };
const THEO: Person = { id: "12121212-3434-4121-8121-121212121212", name: "Theo", photo: "theo/face.jpg" };
const GROUP = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const LATER = /You.ll see each other.s songs once you.re friends\./;
const at = (minutes: number) => new Date(minutesAgo(minutes)).toISOString();
const DAY = 24 * 60;

const profileRow = (person: Person) => ({ id: person.id, display_name: person.name, avatar_url: person.photo, created_at: "2026-10-04T03:00:00+00:00" });
const cardRow = (person: Person, relation: string) => ({ person_id: person.id, person_name: person.name, person_photo: person.photo, relation });
const mutualRow = (person: Person) => ({ person_id: person.id, person_name: person.name, person_photo: person.photo });
const pickRow = (person: Person) => ({
  id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
  user_id: person.id,
  reveal_at: at(7 * DAY),
  track_name: "HUMBLE.",
  artist_name: "Kendrick Lamar",
  album_art_url: COVER,
});

// Casey, whom you aren't connected to, as the database lets you see them.
function stranger({ relation = "none", mutual = [] as Person[] } = {}) {
  database.gives("people_cards", ({ person_ids }: { person_ids: string[] }) => (person_ids.includes(CASEY.id) ? [cardRow(CASEY, relation)] : []));
  database.gives("mutual_friends", ({ p_person_id }: { p_person_id: string }) => (p_person_id === CASEY.id ? mutual.map(mutualRow) : []));
  database.holds("friend_requests", relation === "received" ? [{ from_id: CASEY.id, to_id: YOU.id }] : relation === "sent" ? [{ from_id: YOU.id, to_id: CASEY.id }] : []);
}

// Draws the page, or says "not found". The server's own message for a failed
// draw never counts as either.
async function open(id: string): Promise<Node | "not found"> {
  let missing = false;
  const stream = await renderToReadableStream(createElement(ProfilePage as never, { params: Promise.resolve({ id }) } as never), {
    onError: (error) => void (missing ||= error instanceof Error && error.message === "notFound"),
    progressiveChunkSize: Number.MAX_SAFE_INTEGER, // nothing sent separately
  });
  await stream.allReady;
  const page = await new Response(stream).text();
  return missing ? "not found" : parse(page);
}
async function openStranger() {
  const page = await open(CASEY.id);
  expect(page, "the profile is there").not.toBe("not found");
  return page as Node;
}
const named = (page: Node) => all(page, "h1").map(wordsOf);
const photos = (page: Node) => all(page, "img").map((one) => one.attributes.src);
// Each button as people see it, without the words for screen readers.
const seen = (node: Node): string => node.children.map((child) => (typeof child === "string" ? child : (child.attributes.class ?? "").split(" ").includes("sr-only") ? "" : seen(child))).join("");
const buttons = (page: Node) => all(page, "button").map((one) => seen(one).trim());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubGlobal("fetch", async () => Promise.reject(new Error("No network in unit tests")));
  vi.spyOn(console, "error").mockImplementation(() => {});
  signIn({ photo: YOU.photo });
  database.reset();
  database.holds("profiles", [profileRow(YOU as Person)]);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a stranger's profile", () => {
  it("shows their name, photo, “Add friend” and that you'll see each other's songs once you're friends", async () => {
    stranger();
    const page = await openStranger();
    expect(named(page)).toEqual([expect.stringContaining("Casey")]);
    expect(photos(page)).toContain("/api/avatars/casey/face.jpg");
    expect(wordsOf(page)).toMatch(LATER);
    expect(buttons(page)).toEqual(["Add friend"]);
  });

  it("has “Requested” once you've asked them", async () => {
    stranger({ relation: "sent" });
    const page = await openStranger();
    expect(buttons(page)).toEqual(["Requested"]);
    expect(wordsOf(page)).toMatch(LATER);
  });

  it("has “Accept” and “Decline” when they've asked you", async () => {
    stranger({ relation: "received" });
    const page = await openStranger();
    expect(buttons(page)).toEqual(["Accept", "Decline"]);
    expect(wordsOf(page)).toMatch(LATER);
  });

  it("names your mutual friends, with their faces", async () => {
    stranger({ mutual: [SAM, THEO] });
    const page = await openStranger();
    expect(wordsOf(page)).toContain("Friends with Sam and Theo");
    expect(photos(page)).toEqual(expect.arrayContaining(["/api/avatars/sam/face.jpg", "/api/avatars/theo/face.jpg"]));
  });

  it("names two of four mutual friends and counts the others", async () => {
    stranger({ mutual: [SAM, THEO, ALEX, RILEY] });
    expect(wordsOf(await openStranger())).toContain("Friends with Sam, Theo and 2 others");
  });

  it("says nothing about mutual friends when there are none, or they can't be loaded", async () => {
    stranger();
    expect(wordsOf(await openStranger())).not.toContain("Friends with");
    database.fail("mutual_friends");
    const page = await openStranger();
    expect(named(page)).toEqual([expect.stringContaining("Casey")]);
    expect(wordsOf(page)).not.toContain("Friends with");
  });

  it("never shows picks, how many, a streak, when they joined or groups", async () => {
    stranger();
    // Even if the database gave them away.
    database.holds("picks", [pickRow(CASEY)]);
    database.gives("pick_streaks", [{ user_id: CASEY.id, person_id: CASEY.id, weeks: 7, streak: 7 }]);
    const page = await openStranger();
    expect(named(page)).toEqual([expect.stringContaining("Casey")]);
    const words = wordsOf(page);
    expect(words).not.toMatch(/\bpicks?\b/i);
    expect(words).not.toMatch(/joined|streak|HUMBLE|hasn.t had/i);
    expect(all(page, (one) => "data-streak" in one.attributes || (one.attributes.href ?? "").startsWith("/posts/") || (one.attributes.href ?? "").startsWith("/groups/"))).toEqual([]);
  });
});

describe("a profile's address", () => {
  it("is “not found” for someone unknown or whose account isn't confirmed, unlike a stranger's", async () => {
    stranger(); // the database gives nothing for anyone else
    expect([await open(THEO.id), await open("nope")]).toEqual(["not found", "not found"]);
    expect(await open(CASEY.id)).not.toBe("not found");
  });
});

describe("the profiles of people you're connected to", () => {
  // Each is compared with a stranger's, which these lines set apart.
  async function expectStrangersSaysSo() {
    stranger();
    expect(wordsOf(await openStranger())).toMatch(LATER);
  }

  it("your own is unchanged: when you joined, your picks, Settings and Log out", async () => {
    await expectStrangersSaysSo();
    database.holds("picks", [pickRow(YOU as Person)]);
    const page = (await open(YOU.id)) as Node;
    expect(wordsOf(page)).toMatch(/Joined .* · 1 pick\b.*Settings.*Log out.*Your picks/);
    expect(wordsOf(page)).not.toMatch(LATER);
  });

  it("a friend's is unchanged: when they joined, their picks and “Friends”", async () => {
    await expectStrangersSaysSo();
    database.holds("profiles", [profileRow(SAM)]);
    database.holds("friendships", [{ user_id: YOU.id, friend_id: SAM.id }]);
    database.holds("picks", [pickRow(SAM)]);
    const page = (await open(SAM.id)) as Node;
    expect(wordsOf(page)).toMatch(/Sam.*Joined .* · 1 pick\b.*Friends.*HUMBLE\. by Kendrick Lamar/);
    expect(wordsOf(page)).not.toMatch(LATER);
    expect(wordsOf(page)).not.toContain("Friends with");
  });

  it("a group-mate's is unchanged: when they joined, the group you share, their picks and “Add friend”", async () => {
    await expectStrangersSaysSo();
    database.holds("profiles", [profileRow(RILEY)]);
    database.holds("group_members", [{ user_id: RILEY.id, groups: { id: GROUP, name: "Uni Crew", colour: "#5fd3a0" } }]);
    database.holds("picks", [pickRow(RILEY)]);
    const page = (await open(RILEY.id)) as Node;
    expect(wordsOf(page)).toMatch(/Riley.*Joined .* · 1 pick\b.*Uni Crew.*Add friend.*HUMBLE\. by Kendrick Lamar/);
    expect(wordsOf(page)).not.toMatch(LATER);
    expect(wordsOf(page)).not.toContain("Friends with");
  });
});
