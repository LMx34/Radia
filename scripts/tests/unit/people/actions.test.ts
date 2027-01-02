// Friends and groups (src/features/people/actions.ts): codes, the database's
// answers turned into messages and pages, groups' names, and who is told
// about friend requests (decided from the database, never from the browser).
import { describe, expect, it, vi } from "vitest";
import {
  addFriendWithCode,
  changeFriendRequest,
  createGroup,
  joinGroupWithCode,
  leaveGroup,
  newGroupCode,
  removeFriend,
  removeGroupMember,
  type FriendButtonState,
} from "@/features/people/actions";
import { fake } from "../support/fake-supabase";
import { runAfter } from "../support/next";
import { signOut, testUser } from "../support/user";

const notifications = vi.hoisted(() => ({ sendNotifications: vi.fn() }));
vi.mock("@/features/notifications/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/notifications/server")>()),
  sendNotifications: notifications.sendNotifications,
}));

const FRIEND = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const GROUP = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

describe("adding a friend with their code", () => {
  const add = (code: string) => addFriendWithCode({}, form({ code }));

  it("tidies the code and opens their profile", async () => {
    fake().answer("rpc:add_friend", { data: [{ status: "added", target_id: FRIEND }] });
    await expect(add(" k7mp-3qxr ")).rejects.toMatchObject({ url: `/people/${FRIEND}` });
    expect(fake().argsOf("rpc:add_friend", "rpc")).toEqual([{ p_code: "K7MP3QXR" }]);
  });

  it("opens their profile if you're already friends", async () => {
    fake().answer("rpc:add_friend", { data: [{ status: "already", target_id: FRIEND }] });
    await expect(add("K7MP3QXR")).rejects.toMatchObject({ url: `/people/${FRIEND}` });
  });

  it("explains each other answer, keeping what was typed", async () => {
    const cases: [string, RegExp][] = [
      ["yourself", /your own code/],
      ["group_code", /group’s code/],
      ["not_found", /doesn’t match anyone/],
    ];
    for (const [status, message] of cases) {
      fake().answer("rpc:add_friend", { data: [{ status, target_id: null }] });
      const result = await add("K7MP3QXR");
      expect(result.error, status).toMatch(message);
      expect(result.values).toEqual({ code: "K7MP3QXR" });
    }
  });

  it("refuses a code of the wrong shape without asking the database", async () => {
    expect((await add("1234")).error).toBe("Codes have 8 letters and numbers, like K7MP-3QXR.");
    expect(fake().wasCalled("rpc:add_friend")).toBe(false);
  });

  it("gives a general message when the database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:add_friend", { error: { code: "XX000", message: "down" } });
    expect((await add("K7MP3QXR")).error).toBe("Something went wrong. Please try again.");
  });
});

describe("joining a group with its code", () => {
  const join = (code: string) => joinGroupWithCode({}, form({ code }));

  it("opens the group's page", async () => {
    for (const status of ["joined", "already"]) {
      fake().answer("rpc:join_group", { data: [{ status, target_id: GROUP }] });
      await expect(join("K7MP3QXR"), status).rejects.toMatchObject({ url: `/groups/${GROUP}` });
    }
  });

  it("explains a personal code or a wrong one", async () => {
    fake().answer("rpc:join_group", { data: [{ status: "person_code", target_id: null }] });
    expect((await join("K7MP3QXR")).error).toMatch(/personal code/);
    fake().answer("rpc:join_group", { data: [{ status: "not_found", target_id: null }] });
    expect((await join("K7MP3QXR")).error).toMatch(/doesn’t match a group/);
  });

  it("refuses a code of the wrong shape without asking the database", async () => {
    expect((await join("")).error).toMatch(/8 letters/);
    expect(fake().wasCalled("rpc:join_group")).toBe(false);
  });
});

describe("creating a group", () => {
  const create = (name: string) => createGroup({}, form({ name }));

  it("tidies the name and opens the new group", async () => {
    fake().answer("rpc:create_group", { data: GROUP });
    await expect(create("  Sunday   Club ")).rejects.toMatchObject({ url: `/groups/${GROUP}?add=1` });
    expect(fake().argsOf("rpc:create_group", "rpc")).toEqual([{ p_name: "Sunday Club" }]);
  });

  it("needs a name, of up to 30 characters (an emoji counts as one)", async () => {
    expect((await create("  ")).error).toBe("Please give your group a name.");
    expect((await create("a".repeat(31))).error).toBe("Please keep the name to 30 characters or fewer.");
    fake().answer("rpc:create_group", { data: GROUP });
    await expect(create("🎸".repeat(30))).rejects.toMatchObject({ url: `/groups/${GROUP}?add=1` });
  });
});

describe("friend request buttons", () => {
  const press = (step: string, relation: FriendButtonState["relation"] = "none", personId = FRIEND) =>
    changeFriendRequest({ relation }, form({ personId, step }));

  it("refuses an unknown step or person without asking the database", async () => {
    for (const step of ["__proto__", "constructor", "toString", "hasOwnProperty", "delete", ""]) {
      expect(await press(step), step).toEqual({ relation: "none", error: "That didn’t work. Please try again." });
    }
    expect((await press("ask", "none", "not-an-id")).error).toBeDefined();
    expect(fake().calls.filter((call) => call.method === "rpc")).toEqual([]);
  });

  it("asks the database to do each step, and shows how you're now linked", async () => {
    const steps: [string, string, string][] = [
      ["ask", "send_friend_request", "sent"],
      ["cancel", "cancel_friend_request", "none"],
      ["accept", "accept_friend_request", "friend"],
      ["decline", "decline_friend_request", "none"],
    ];
    for (const [step, rpc, answer] of steps) {
      fake().answer(`rpc:${rpc}`, { data: answer });
      expect(await press(step), step).toEqual({ relation: answer });
      expect(fake().argsOf(`rpc:${rpc}`, "rpc"), step).toEqual([{ p_person_id: FRIEND }]);
    }
  });

  it("keeps the button as it was if the database fails or answers oddly", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:send_friend_request", { data: "blocked" });
    expect(await press("ask", "none")).toEqual({ relation: "none", error: "That didn’t work. Please try again." });
  });

  it("tells them about a new request", async () => {
    fake().answer("table:friend_requests", { data: [] });
    fake().answer("rpc:send_friend_request", { data: "sent" });
    await press("ask");
    await runAfter();
    expect(notifications.sendNotifications).toHaveBeenCalledWith(
      [FRIEND],
      "friend_request",
      expect.objectContaining({ body: `${testUser.displayName} sent you a friend request` }),
    );
  });

  it("tells them when you accept their request", async () => {
    fake().answer("table:friend_requests", { data: [{ from_id: FRIEND }] });
    fake().answer("rpc:accept_friend_request", { data: "friend" });
    await press("accept", "received");
    await runAfter();
    expect(notifications.sendNotifications).toHaveBeenCalledWith(
      [FRIEND],
      "request_accepted",
      expect.objectContaining({ url: `/people/${testUser.id}` }),
    );
    expect(fake().argsOf("table:friend_requests", "or")).toEqual([
      `and(from_id.eq.${FRIEND},to_id.eq.${testUser.id}),and(from_id.eq.${testUser.id},to_id.eq.${FRIEND})`,
    ]);
  });

  it("tells them when asking them back makes you friends straight away", async () => {
    fake().answer("table:friend_requests", { data: [{ from_id: FRIEND }] });
    fake().answer("rpc:send_friend_request", { data: "friend" });
    await press("ask", "received");
    await runAfter();
    expect(notifications.sendNotifications).toHaveBeenCalledWith([FRIEND], "request_accepted", expect.anything());
  });

  it("tells nobody when pressing accept again for someone who's already a friend, whatever the browser claims", async () => {
    // No request is waiting (they're already friends), but the browser says
    // the button showed "none", as a forged request could, again and again.
    fake().answer("table:friend_requests", { data: [] });
    fake().answer("rpc:accept_friend_request", { data: "friend" });
    for (let i = 0; i < 3; i += 1) await press("accept", "none");
    await runAfter();
    expect(notifications.sendNotifications).not.toHaveBeenCalled();
  });

  it("tells them only once when you press Add friend again while your request is waiting", async () => {
    // The database answers "sent" again for a request that's already there.
    fake().answer("table:friend_requests", { data: [] }, { data: [{ from_id: testUser.id }] });
    fake().answer("rpc:send_friend_request", { data: "sent" });
    for (let i = 0; i < 3; i += 1) await press("ask", "none");
    await runAfter();
    expect(notifications.sendNotifications).toHaveBeenCalledTimes(1);
  });

  it("still does the step, but tells nobody, if the waiting requests can't be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("table:friend_requests", { error: { code: "XX000", message: "down" } });
    fake().answer("rpc:accept_friend_request", { data: "friend" });
    fake().answer("rpc:send_friend_request", { data: "sent" });
    expect(await press("accept", "received")).toEqual({ relation: "friend" });
    expect(await press("ask", "none")).toEqual({ relation: "sent" });
    await runAfter();
    expect(notifications.sendNotifications).not.toHaveBeenCalled();
  });

  it("tells nobody when cancelling or declining", async () => {
    fake().answer("rpc:cancel_friend_request", { data: "none" });
    fake().answer("rpc:decline_friend_request", { data: "none" });
    await press("cancel", "sent");
    await press("decline", "received");
    await runAfter();
    expect(notifications.sendNotifications).not.toHaveBeenCalled();
  });
});

describe("removing friends, leaving and managing groups", () => {
  it("removes a friend, then shows People", async () => {
    await expect(removeFriend(form({ friendId: FRIEND }))).rejects.toMatchObject({ url: "/people" });
    expect(fake().argsOf("rpc:remove_friend", "rpc")).toEqual([{ p_friend_id: FRIEND }]);
  });

  it("stays put if the database refuses", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:leave_group", { error: { code: "42501", message: "no" } });
    await expect(leaveGroup(form({ groupId: GROUP }))).resolves.toBeUndefined();
  });

  it("ignores anything that isn't an ID", async () => {
    await removeFriend(form({ friendId: "x" }));
    await leaveGroup(form({ groupId: "x" }));
    await removeGroupMember(form({ groupId: GROUP, memberId: "x" }));
    await newGroupCode(form({ groupId: "'; drop table groups; --" }));
    expect(fake().calls).toEqual([]);
  });

  it("passes the creator's requests on (the database checks they're the creator)", async () => {
    await removeGroupMember(form({ groupId: GROUP, memberId: FRIEND }));
    await newGroupCode(form({ groupId: GROUP }));
    expect(fake().argsOf("rpc:remove_group_member", "rpc")).toEqual([{ p_group_id: GROUP, p_member_id: FRIEND }]);
    expect(fake().argsOf("rpc:new_group_code", "rpc")).toEqual([{ p_group_id: GROUP }]);
  });
});

describe("logged out", () => {
  it("every action sends you to log in, before asking the database anything", async () => {
    signOut();
    await expect(addFriendWithCode({}, form({ code: "K7MP3QXR" }))).rejects.toMatchObject({ url: "/login" });
    await expect(joinGroupWithCode({}, form({ code: "K7MP3QXR" }))).rejects.toMatchObject({ url: "/login" });
    await expect(createGroup({}, form({ name: "x" }))).rejects.toMatchObject({ url: "/login" });
    await expect(changeFriendRequest({ relation: "none" }, form({ personId: FRIEND, step: "ask" }))).rejects.toMatchObject({ url: "/login" });
    await expect(removeFriend(form({ friendId: FRIEND }))).rejects.toMatchObject({ url: "/login" });
    expect(fake().calls).toEqual([]);
  });
});
