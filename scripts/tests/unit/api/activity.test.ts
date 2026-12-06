// Counting visits (src/app/api/activity/route.ts): the open app posts here,
// and the database's record_visit() decides whether it's a new visit.
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import * as route from "@/app/api/activity/route";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";

const post = () => route.POST(new NextRequest("https://radia.test/api/activity", { method: "POST" }));
const HTTP_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

describe("POST /api/activity", () => {
  it("records a visit for the logged-in person and answers 204 with no body", async () => {
    const response = await post();
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(fake().callsFor("rpc:record_visit")).toHaveLength(1);
  });

  it("refuses logged-out visitors with 401, without calling anything", async () => {
    signOut();
    const response = await post();
    expect(response.status).toBe(401);
    expect(fake().wasCalled("rpc:record_visit")).toBe(false);
  });

  it("logs a database failure and still answers 204", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:record_visit", { error: { code: "XX000", message: "down" } });
    const response = await post();
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(fake().wasCalled("rpc:record_visit")).toBe(true);
    expect(logged).toHaveBeenCalled();
  });

  it("is POST only", async () => {
    expect(Object.keys(route).filter((name) => HTTP_METHODS.includes(name))).toEqual(["POST"]);
    expect((await post()).status).toBe(204);
  });
});
