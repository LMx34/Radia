// "Sync now" on Radia Agents' "Data and spending" page (src/features/agents/actions.ts): for
// admins only, checked before anything else.
import { beforeEach, expect, it, vi } from "vitest";
import { syncNow } from "@/features/agents/actions";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";

const sync = vi.hoisted(() => ({ syncPullRequests: vi.fn() }));
vi.mock("@/features/agents/sync", () => sync);

const outcome = () => syncNow().catch((thrown: unknown) => thrown);

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  fake().answer("rpc:is_admin", { data: true });
  sync.syncPullRequests.mockResolvedValue({ ok: true, saved: 4, removed: 0 });
});

it("syncs for an admin, and gives back no error", async () => {
  expect(await syncNow()).toEqual({});
  expect(sync.syncPullRequests).toHaveBeenCalledTimes(1);
});

it("says so when the sync fails", async () => {
  sync.syncPullRequests.mockResolvedValue({ ok: false });
  expect(await syncNow()).toEqual({ error: expect.stringMatching(/\S/) });
});

it("says 'not found' to someone who isn't an admin, and doesn't sync", async () => {
  fake().answer("rpc:is_admin", { data: false });
  expect(await outcome()).toHaveProperty("message", "notFound");
  expect(sync.syncPullRequests).not.toHaveBeenCalled();
});

it("sends a logged-out visitor to the login page, and doesn't sync", async () => {
  signOut();
  expect(await outcome()).toMatchObject({ url: "/login" });
  expect(sync.syncPullRequests).not.toHaveBeenCalled();
});
