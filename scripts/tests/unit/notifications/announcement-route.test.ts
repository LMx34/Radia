// The address GitHub Actions calls to send the one-off announcement
// (src/app/api/notifications/announcement/route.ts). It has no login, so its
// password (ANNOUNCEMENT_SECRET) is all that stops anyone else sending it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/notifications/announcement/route";

const notifications = vi.hoisted(() => ({ sendAnnouncement: vi.fn() }));
vi.mock("@/features/notifications/server", () => notifications);

const SECRET = "a-long-enough-announcement-password-0123456789";

function call(query = "", authorization: string | null = `Bearer ${SECRET}`) {
  const headers: Record<string, string> = authorization === null ? {} : { authorization };
  return POST(new NextRequest(`https://radia.test/api/notifications/announcement${query}`, { method: "POST", headers }));
}

beforeEach(() => {
  vi.stubEnv("ANNOUNCEMENT_SECRET", SECRET);
  notifications.sendAnnouncement.mockResolvedValue({ status: "sent", devices: 4 });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the announcement's address", () => {
  it("refuses without the password, or with a wrong one", async () => {
    expect((await call("", null)).status).toBe(401);
    expect((await call("", "Bearer guess")).status).toBe(401);
    expect((await call("", SECRET)).status).toBe(401); // missing "Bearer "
    expect((await call("", `Bearer ${SECRET.slice(0, -1)}`)).status).toBe(401); // all but the last letter
    expect(notifications.sendAnnouncement).not.toHaveBeenCalled();
  });

  it("refuses everyone when the password isn't set, or is too short to be real", async () => {
    vi.stubEnv("ANNOUNCEMENT_SECRET", "");
    expect((await call("", "Bearer ")).status).toBe(401);
    expect((await call("", "Bearer undefined")).status).toBe(401);
    vi.stubEnv("ANNOUNCEMENT_SECRET", "short");
    expect((await call("", "Bearer short")).status).toBe(401);
    expect(notifications.sendAnnouncement).not.toHaveBeenCalled();
  });

  it("sends it, and says what happened", async () => {
    const response = await call();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "sent", devices: 4 });
    expect(notifications.sendAnnouncement).toHaveBeenCalledWith({ dryRun: false });
  });

  it("only checks, sending nothing, with ?dry=1 (on the live site too)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    notifications.sendAnnouncement.mockResolvedValue({ status: "dry run", devices: 4, alreadySent: false });
    const response = await call("?dry=1");
    expect(await response.json()).toEqual({ status: "dry run", devices: 4, alreadySent: false });
    expect(notifications.sendAnnouncement).toHaveBeenCalledWith({ dryRun: true });
  });

  it("treats any query string as a dry run, so a mistyped check can never send", async () => {
    for (const query of ["?dry=true", "?dry=0", "?dry", "?dryRun=1", "?DRY=1", "?anything=else"]) {
      notifications.sendAnnouncement.mockClear();
      await call(query);
      expect(notifications.sendAnnouncement, query).toHaveBeenCalledWith({ dryRun: true });
    }
  });

  it("answers 500 when sending fails, without saying why", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    notifications.sendAnnouncement.mockRejectedValue(new Error("database down"));
    const response = await call();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Something went wrong." });
  });
});
