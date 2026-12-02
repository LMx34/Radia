// Profile photos (src/app/api/avatars/[userId]/[file]/route.ts). The login
// gate skips this route (the address ends in .jpg), so the route itself must
// refuse logged-out visitors, and must check the address before it asks
// storage for anything.
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/avatars/[userId]/[file]/route";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";

const USER = "3f2b6c1e-8a4d-4f0e-9b7a-2c5d1e9f0a12";
const FILE = "9d0f2c5d-1e9f-4a12-8a4d-3f2b6c1e0a12";

function get(userId: string, file: string) {
  const request = new NextRequest(`https://radia.test/api/avatars/${userId}/${file}`);
  return GET(request, { params: Promise.resolve({ userId, file }) });
}

describe("the profile photo route", () => {
  it("refuses logged-out visitors, without touching storage", async () => {
    signOut();
    const response = await get(USER, `${FILE}.jpg`);
    expect(response.status).toBe(401);
    expect(fake().wasCalled("storage:avatars:download")).toBe(false);
  });

  it("says 'not found' for a malformed address, before asking storage", async () => {
    for (const [userId, file] of [
      ["not-an-id", `${FILE}.jpg`],
      [USER, "../secret.jpg"],
      [USER, `${FILE}.svg`],
      [USER, `${FILE}.jpg.html`],
      [USER, `${FILE.toUpperCase()}.jpg`],
      [USER, "photo.jpg"],
    ]) {
      const response = await get(userId, file);
      expect(response.status, `${userId}/${file}`).toBe(404);
    }
    expect(fake().wasCalled("storage:avatars:download")).toBe(false);
  });

  it("says 'not found' when storage refuses (the rules hide it) or has no such photo", async () => {
    fake().answer("storage:avatars:download", { error: { message: "Object not found" } });
    expect((await get(USER, `${FILE}.jpg`)).status).toBe(404);
  });

  it("passes the photo on with its own type, kept by the browser, and never sniffed", async () => {
    fake().answer("storage:avatars:download", { data: new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])]) });
    const response = await get(USER, `${FILE}.png`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(fake().argsOf("storage:avatars:download", "download")).toEqual([`${USER}/${FILE}.png`]);
  });
});
