// Adding friends straight to a group (src/features/groups/actions.ts): who's
// told, what's said when someone can't be added, and the setting. The rules
// themselves are the database's (npm run test:db).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addFriendsToGroup, markGroupOpened, setFriendsCanAdd } from "@/features/groups/actions";
import { fake } from "../support/fake-supabase";
import { nextState, runAfter } from "../support/next";
import { signOut, testUser } from "../support/user";

const notifications = vi.hoisted(() => ({ sendNotifications: vi.fn() }));
vi.mock("@/features/notifications/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/notifications/server")>()),
  sendNotifications: notifications.sendNotifications,
}));

const GROUP = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const SAM = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const MIA = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ADD = "rpc:add_friends_to_group";
const added = (...ids: string[]) => ({ data: ids.map((id) => ({ added_id: id })) });

beforeEach(() => {
  notifications.sendNotifications.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  fake().answer("table:groups", { data: { name: "Sunday Club" } });
});

describe("adding friends to a group", () => {
  it("adds the ones ticked, tells them, and refreshes the page", async () => {
    fake().answer(ADD, added(SAM, MIA));
    expect(await addFriendsToGroup(GROUP, [SAM, MIA])).toEqual({ added: 2 });
    expect(fake().argsOf(ADD, "rpc")).toEqual([{ p_group_id: GROUP, p_friend_ids: [SAM, MIA] }]);
    expect(nextState.refreshes).toBe(1);
    expect(notifications.sendNotifications).not.toHaveBeenCalled(); // only after the page has its answer
    await runAfter();
    expect(notifications.sendNotifications).toHaveBeenCalledTimes(1);
    expect(notifications.sendNotifications).toHaveBeenCalledWith(
      [SAM, MIA],
      "group_add",
      expect.objectContaining({ body: `${testUser.displayName} added you to Sunday Club`, url: `/groups/${GROUP}` }),
    );
  });

  it("tells only the people really added, and says how many weren't", async () => {
    fake().answer(ADD, added(MIA));
    expect(await addFriendsToGroup(GROUP, [SAM, MIA])).toEqual({ added: 1, error: "1 friend couldn’t be added. Everyone else is in." });
    await runAfter();
    expect(notifications.sendNotifications.mock.calls.map(([people]) => people)).toEqual([[MIA]]);
  });

  it("counts someone another member has just added as in, without telling them again", async () => {
    fake().answer(ADD, added());
    fake().answer("table:group_members", { data: [{ user_id: SAM }] });
    expect(await addFriendsToGroup(GROUP, [SAM])).toEqual({ added: 0 });
    await runAfter();
    expect(notifications.sendNotifications).not.toHaveBeenCalled();
  });

  it("tells nobody when nobody was added", async () => {
    fake().answer(ADD, added());
    expect(await addFriendsToGroup(GROUP, [SAM])).toEqual({ added: 0, error: "They couldn’t be added. Try sending them the code instead." });
    await runAfter();
    expect(notifications.sendNotifications).not.toHaveBeenCalled();
  });

  it("gives each time its own tag, so being added again shows again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    fake().answer(ADD, added(SAM));
    await addFriendsToGroup(GROUP, [SAM]);
    vi.setSystemTime(Date.now() + 1000);
    await addFriendsToGroup(GROUP, [SAM]);
    vi.useRealTimers();
    await runAfter();
    const tags = notifications.sendNotifications.mock.calls.map(([, , message]) => message.tag);
    expect(new Set(tags).size).toBe(2);
  });

  it("still tells them if the group's name can't be read", async () => {
    fake().answer(ADD, added(SAM));
    fake().answer("table:groups", { error: { code: "XX000", message: "down" } });
    await addFriendsToGroup(GROUP, [SAM]);
    await runAfter();
    expect(notifications.sendNotifications.mock.calls[0]?.[2].body).toBe(`${testUser.displayName} added you to a group`);
  });

  it("says so, and tells nobody, when the database refuses", async () => {
    fake().answer(ADD, { error: { code: "42501", message: "no" } });
    expect(await addFriendsToGroup(GROUP, [SAM])).toEqual({ added: 0, error: "Something went wrong. Please try again." });
    await runAfter();
    expect(notifications.sendNotifications).not.toHaveBeenCalled();
  });

  it("refuses anything that isn't a group and some people, without asking the database", async () => {
    for (const [group, people] of [["nope", [SAM]], [GROUP, []], [GROUP, ["nope"]], [GROUP, null], [GROUP, Array(201).fill(SAM)]] as [string, string[]][]) {
      expect((await addFriendsToGroup(group, people)).error).toBeTruthy();
    }
    expect(fake().wasCalled(ADD)).toBe(false);
  });

  it("needs you to be logged in", async () => {
    signOut();
    await expect(addFriendsToGroup(GROUP, [SAM])).rejects.toMatchObject({ url: "/login" });
  });
});

describe("opening a group you've been added to", () => {
  it("clears only your own “New”, and refreshes", async () => {
    await markGroupOpened(GROUP);
    const calls = fake().callsFor("table:unseen_group_adds");
    expect(calls.map((call) => call.method)).toContain("delete");
    expect(calls.filter((call) => call.method === "eq").map((call) => call.args)).toEqual([["group_id", GROUP], ["user_id", testUser.id]]);
    expect(nextState.refreshes).toBe(1);
  });
});

describe("“Friends can add me to groups”", () => {
  it("saves on and off, and refuses anything else", async () => {
    expect(await setFriendsCanAdd(false)).toEqual({ ok: true });
    expect(await setFriendsCanAdd(true)).toEqual({ ok: true });
    expect(await setFriendsCanAdd("no" as never)).toEqual({ ok: false });
    expect(fake().callsFor("rpc:set_my_preference").map((call) => call.args)).toEqual([
      [{ key: "friendsCanAddToGroups", value: false }],
      [{ key: "friendsCanAddToGroups", value: true }],
    ]);
  });
});
