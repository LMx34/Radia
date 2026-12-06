// Who may open the admin centre (src/features/admin/access.ts). The database
// decides who's an admin (is_admin()); everyone else is told the page doesn't
// exist, so the area's existence isn't revealed.
import { describe, expect, it, vi } from "vitest";
import { requireAdmin } from "@/features/admin/access";
import { fake } from "../support/fake-supabase";
import { signOut, testUser } from "../support/user";

// What requireAdmin() ends in: "allowed", or what it threw (a Redirect, or
// the Error("notFound") the stand-in for notFound() throws).
const outcome = () => requireAdmin().then(() => "allowed", (thrown: unknown) => thrown);

describe("requireAdmin", () => {
  it("gives back the current user when the database says they're an admin", async () => {
    fake().answer("rpc:is_admin", { data: true });
    expect(await requireAdmin()).toEqual(testUser);
    expect(fake().wasCalled("rpc:is_admin")).toBe(true);
  });

  it("sends a logged-out visitor to the login page", async () => {
    signOut();
    fake().answer("rpc:is_admin", { data: true });
    expect(await outcome()).toMatchObject({ url: "/login" });
  });

  it("says 'not found' to a logged-in person who isn't an admin", async () => {
    fake().answer("rpc:is_admin", { data: false });
    expect(await outcome()).toHaveProperty("message", "notFound");
  });

  it("says 'not found' when the answer is empty", async () => {
    fake().answer("rpc:is_admin", { data: null });
    expect(await outcome()).toHaveProperty("message", "notFound");
  });

  it("says 'not found' when checking fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:is_admin", { data: true, error: { code: "XX000", message: "down" } });
    expect(await outcome()).toHaveProperty("message", "notFound");
  });
});
