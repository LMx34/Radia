// The friend-request buttons when the request never reaches Radia
// (src/features/people/send-friend-request.ts): the button goes back with a
// note, rather than the page being replaced with an error.
import { beforeEach, describe, expect, it, vi } from "vitest";

const changeFriendRequest = vi.fn();
vi.mock("@/features/people/actions", () => ({ changeFriendRequest }));
vi.mock("next/navigation", async (importOriginal) => await importOriginal());

const { redirect } = await import("next/navigation");
const { sendFriendRequest } = await import("@/features/people/send-friend-request");

beforeEach(() => void changeFriendRequest.mockReset());

describe("sending a friend request", () => {
  it("passes on Radia's answer", async () => {
    changeFriendRequest.mockResolvedValue({ relation: "sent" });
    const form = new FormData();
    expect(await sendFriendRequest({ relation: "none" }, form)).toEqual({ relation: "sent" });
    expect(changeFriendRequest).toHaveBeenCalledWith({ relation: "none" }, form);
  });

  it("puts the button back with a note when there's no connection", async () => {
    changeFriendRequest.mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await sendFriendRequest({ relation: "received" }, new FormData())).toEqual({
      relation: "received",
      error: "That didn’t work. Please try again.",
    });
  });

  it("still sends someone who's been logged out to log in", async () => {
    changeFriendRequest.mockImplementation(async () => redirect("/login"));
    await expect(sendFriendRequest({ relation: "none" }, new FormData())).rejects.toMatchObject({
      digest: expect.stringContaining("/login"),
    });
  });
});
