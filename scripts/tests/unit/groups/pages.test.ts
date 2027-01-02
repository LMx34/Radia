// Adding friends to groups, as it's drawn: "Add friends" on a group's page,
// the "New" tag on People, the dot on the planet and the box in Settings.
import { createElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { all, parse, wordsOf, type Node } from "../admin/outline";
import { database } from "../reactions/database";
import { signIn, testUser } from "../support/user";

vi.mock("@/lib/supabase/server", () => import("../reactions/database"));
vi.mock("next/link", async () => ({ default: (await import("../reactions/stand-ins")).Link }));
vi.mock("next/image", async () => ({ default: (await import("../reactions/stand-ins")).Picture }));
vi.mock("next/navigation", async () => (await import("../reactions/stand-ins")).navigation);
vi.mock("@/components/bottom-sheet", async () => (await import("../reactions/stand-ins")).bottomSheet);
vi.mock("@/features/navigation/back-link", () => ({ BackLink: () => null, TrackNavigation: () => null }));
vi.mock("@/features/settings/photo-form", () => ({ PhotoForm: () => null }));
vi.mock("@/features/settings/name-form", () => ({ NameForm: () => null }));
vi.mock("@/features/feedback/button", () => ({ FeedbackButton: () => null }));

const { default: GroupPage } = await import("@/app/(app)/groups/[id]/page");
const { default: PeoplePage } = await import("@/app/(app)/people/page");
const { default: SettingsPage } = await import("@/app/(app)/settings/page");
const { BottomNav } = await import("@/features/navigation/bottom-nav");

const GROUP = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const friend = (name: string, canAdd = true) => ({ person_id: `id-${name}`, person_name: name, person_photo: null, can_add: canAdd });

async function draw(page: ReactNode): Promise<Node> {
  const stream = await renderToReadableStream(page, { progressiveChunkSize: Number.MAX_SAFE_INTEGER });
  await stream.allReady;
  return parse(await new Response(stream).text());
}
const group = (search: Record<string, string> = {}) =>
  draw(createElement(GroupPage as never, { params: Promise.resolve({ id: GROUP }), searchParams: Promise.resolve(search) } as never));
const rows = (page: Node) => all(page, (node) => "data-friend-to-add" in node.attributes);
const has = (name: string) => (node: Node) => name in node.attributes;

beforeEach(() => {
  vi.stubGlobal("fetch", async () => Promise.reject(new Error("No network in unit tests")));
  vi.spyOn(console, "error").mockImplementation(() => {});
  signIn();
  database.reset();
  const row = (id: string, name: string) => ({
    id,
    name,
    colour: "mint",
    invite_code: "ABCD2345",
    created_by: testUser.id,
    group_members: [{ count: 1, joined_at: "2027-01-01T00:00:00Z", profiles: { id: testUser.id, display_name: "You", avatar_url: null } }],
  });
  database.holds("groups", [row(GROUP, "Sunday Club"), row(OTHER, "Uni Crew")]);
});

describe("a group's page", () => {
  it("keeps the list closed until it's asked for", async () => {
    database.gives("friends_to_add", [friend("Mia")]);
    expect(rows(await group())).toEqual([]);
  });

  it("opens with the list up just after you've made the group, A to Z", async () => {
    database.gives("friends_to_add", [friend("Zoë"), friend("adam"), friend("Mia", false)]);
    const page = await group({ add: "1" });
    expect(rows(page).map(wordsOf).map((words) => words.replace(/^\S (?=\S)/, ""))).toEqual([
      expect.stringContaining("adam"),
      expect.stringMatching(/Mia.*Send them the code instead/),
      expect.stringContaining("Zoë"),
    ]);
    const boxes = all(page, (node) => node.attributes.type === "checkbox");
    expect(boxes.map((box) => "disabled" in box.attributes)).toEqual([false, true, false]);
    const [button] = all(page, has("data-add-chosen"));
    expect("disabled" in button!.attributes).toBe(true); // nobody ticked yet
  });

  it("has a search box only with more than 10 friends to choose from", async () => {
    const some = (count: number) => Array.from({ length: count }, (_, n) => friend(`Friend ${n}`));
    database.gives("friends_to_add", some(10));
    expect(all(await group({ add: "1" }), (node) => node.attributes.type === "search")).toHaveLength(0);
    database.gives("friends_to_add", some(11));
    expect(all(await group({ add: "1" }), (node) => node.attributes.type === "search")).toHaveLength(1);
  });

  it("says when there's nobody left to add, and when they couldn't be loaded", async () => {
    database.gives("friends_to_add", []);
    expect(wordsOf(await group({ add: "1" }))).toContain("You have no more friends to add.");
    database.fail("friends_to_add");
    const page = await group({ add: "1" });
    expect(wordsOf(page)).toContain("Your friends couldn’t be loaded.");
    expect(wordsOf(page)).toContain("Sunday Club"); // the rest of the page is fine
  });
});

describe("the “New” tag and the dot", () => {
  it("is only on the groups you've been added to and haven't opened", async () => {
    database.holds("unseen_group_adds", [{ group_id: GROUP, user_id: testUser.id }]);
    const page = await draw(createElement(PeoplePage));
    const marked = all(page, (node) => node.tag === "a" && all(node, has("data-new-group")).length > 0);
    expect(marked.map((node) => node.attributes.href)).toEqual([`/groups/${GROUP}`]);
  });

  it("puts a dot on the planet, and says why", async () => {
    const dots = async (props: Record<string, number>) => {
      const bar = await draw(createElement(BottomNav, props));
      return [all(bar, has("data-new-groups")).length, wordsOf(bar).replace(/\s+/g, " ")] as const;
    };
    expect((await dots({}))[0]).toBe(0);
    const [one, words] = await dots({ newGroups: 1 });
    expect(one).toBe(1);
    expect(words).toContain("People, 1 new group");
    const [both, bothWords] = await dots({ newGroups: 2, friendRequests: 1 });
    expect(both).toBe(1);
    expect(bothWords).toContain("People, 1 friend request, 2 new groups");
  });
});

describe("Settings", () => {
  const box = async () => {
    const page = await draw(createElement(SettingsPage));
    const find = (name: string) => all(page, (node) => node.attributes["data-switch"] === name)[0]?.attributes["aria-checked"];
    return { add: find("friends-can-add"), notify: find("group_add"), words: wordsOf(page) };
  };

  it("has both switches on until they're turned off", async () => {
    database.gives("my_preferences", {});
    expect(await box()).toMatchObject({ add: "true", notify: "true" });
  });

  it("shows what's saved", async () => {
    database.gives("my_preferences", { friendsCanAddToGroups: false });
    const on = { reminder: true, reveal: true, friend_request: true, request_accepted: true, comment: true, golden_record: true, mix: true };
    database.holds("notification_settings", [{ user_id: testUser.id, ...on, group_add: false }]);
    expect(await box()).toMatchObject({ add: "false", notify: "false" });
  });

  it("never shows a switch it isn't sure of", async () => {
    database.fail("my_preferences");
    const seen = await box();
    expect(seen.add).toBeUndefined();
    expect(seen.words).toContain("This setting couldn’t be loaded.");
  });
});
