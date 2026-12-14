// "Add friend" on a "People you might know" row (requestSuggestedFriend in
// src/features/suggestions/actions.ts): it asks the database's
// request_friend_from_suggestion (which sends the request exactly as
// send_friend_request does, and records that it came from a suggestion),
// answers with how you're now linked, and tells the other person the same way
// "Add friend" does anywhere else. Anything else is { ok: false }.
import { describe, expect, it, vi } from "vitest";
import { requestSuggestedFriend } from "@/features/suggestions/actions";
import { MESSAGES } from "@/features/notifications/server";
import { fake } from "../support/fake-supabase";
import { runAfter } from "../support/next";
import { signOut, testUser } from "../support/user";

const notifications = vi.hoisted(() => ({ sendNotifications: vi.fn() }));
vi.mock("@/features/notifications/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/notifications/server")>()),
  sendNotifications: notifications.sendNotifications,
}));

const PERSON = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const RPC = "rpc:request_friend_from_suggestion";

// What the database says about requests waiting between you before the tap.
const nothingWaiting = () => fake().answer("table:friend_requests", { data: [] });
const theyHadAsked = () => fake().answer("table:friend_requests", { data: [{ from_id: PERSON }] });

describe("refusing before asking the database", () => {
  it("refuses a logged-out visitor, and records nothing", async () => {
    signOut();
    fake().answer(RPC, { data: "sent" });
    expect(await requestSuggestedFriend(PERSON)).toEqual({ ok: false });
    expect(fake().wasCalled(RPC)).toBe(false);
    expect(fake().wasCalled("rpc:send_friend_request")).toBe(false);
    await runAfter();
    expect(notifications.sendNotifications).not.toHaveBeenCalled();
  });

  it("refuses anything that isn't a person's id, and records nothing", async () => {
    fake().answer(RPC, { data: "sent" });
    for (const id of ["", "not-an-id", "'; drop table friend_requests; --", `${PERSON}x`]) {
      expect(await requestSuggestedFriend(id), id).toEqual({ ok: false });
    }
    expect(fake().wasCalled(RPC)).toBe(false);
    await runAfter();
    expect(notifications.sendNotifications).not.toHaveBeenCalled();
  });

  it("gives { ok: false } for your own id (the database refuses it), and tells nobody", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    nothingWaiting();
    fake().answer(RPC, { error: { code: "22023", message: "You can't send yourself a friend request." } });
    expect(await requestSuggestedFriend(testUser.id)).toEqual({ ok: false });
    await runAfter();
    expect(notifications.sendNotifications).not.toHaveBeenCalled();
  });
});

describe("asking the database", () => {
  it("calls request_friend_from_suggestion with { p_person_id }, and not the ordinary send_friend_request", async () => {
    nothingWaiting();
    fake().answer(RPC, { data: "sent" });
    await requestSuggestedFriend(PERSON);
    expect(fake().callsFor(RPC).map((call) => call.args)).toEqual([[{ p_person_id: PERSON }]]);
    expect(fake().wasCalled("rpc:send_friend_request")).toBe(false);
  });

  it("answers { ok: true, relation: \"sent\" } when the request was sent", async () => {
    nothingWaiting();
    fake().answer(RPC, { data: "sent" });
    expect(await requestSuggestedFriend(PERSON)).toEqual({ ok: true, relation: "sent" });
    expect(fake().wasCalled(RPC)).toBe(true);
  });

  it("answers { ok: true, relation: \"friend\" } when they'd already asked you, so you're now friends", async () => {
    theyHadAsked();
    fake().answer(RPC, { data: "friend" });
    expect(await requestSuggestedFriend(PERSON)).toEqual({ ok: true, relation: "friend" });
  });

  it("gives { ok: false } when the database fails, and tells nobody", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    nothingWaiting();
    fake().answer(RPC, { error: { code: "XX000", message: "down" } });
    expect(await requestSuggestedFriend(PERSON)).toEqual({ ok: false });
    await runAfter();
    expect(notifications.sendNotifications).not.toHaveBeenCalled();
  });

  it("gives { ok: false } for any other answer from the database, and tells nobody", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const answer of ["received", "none", "blocked", null, 3]) {
      nothingWaiting();
      fake().answer(RPC, { data: answer });
      expect(await requestSuggestedFriend(PERSON), String(answer)).toEqual({ ok: false });
    }
    await runAfter();
    expect(notifications.sendNotifications).not.toHaveBeenCalled();
  });
});

describe("notifications, as for \"Add friend\" anywhere else", () => {
  it("sends them a friend request notification for a new request", async () => {
    nothingWaiting();
    fake().answer(RPC, { data: "sent" });
    await requestSuggestedFriend(PERSON);
    await runAfter();
    expect(notifications.sendNotifications).toHaveBeenCalledTimes(1);
    expect(notifications.sendNotifications).toHaveBeenCalledWith(
      [PERSON],
      "friend_request",
      MESSAGES.friendRequest(testUser.displayName, testUser.id),
    );
  });

  it("sends them a \"request accepted\" notification when the tap made you friends because they'd asked you", async () => {
    theyHadAsked();
    fake().answer(RPC, { data: "friend" });
    await requestSuggestedFriend(PERSON);
    await runAfter();
    expect(notifications.sendNotifications).toHaveBeenCalledTimes(1);
    expect(notifications.sendNotifications).toHaveBeenCalledWith(
      [PERSON],
      "request_accepted",
      MESSAGES.requestAccepted(testUser.displayName, testUser.id),
    );
  });

  it("tells them only once when you tap again while your request is already waiting", async () => {
    fake().answer("table:friend_requests", { data: [] }, { data: [{ from_id: testUser.id }] });
    fake().answer(RPC, { data: "sent" });
    const results = [];
    for (let i = 0; i < 3; i += 1) results.push(await requestSuggestedFriend(PERSON));
    await runAfter();
    expect(results).toEqual([
      { ok: true, relation: "sent" },
      { ok: true, relation: "sent" },
      { ok: true, relation: "sent" },
    ]);
    expect(notifications.sendNotifications).toHaveBeenCalledTimes(1);
  });

  it("tells nobody when you were already friends and nobody had asked", async () => {
    nothingWaiting();
    fake().answer(RPC, { data: "friend" });
    expect(await requestSuggestedFriend(PERSON)).toEqual({ ok: true, relation: "friend" });
    await runAfter();
    expect(notifications.sendNotifications).not.toHaveBeenCalled();
  });
});
