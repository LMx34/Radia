// The address the database's timer calls every 15 minutes
// (src/app/api/notifications/scheduled/route.ts). It has no login, so its
// password is all that stops anyone else triggering notifications, and the
// test-only options must be ignored on the live site.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/notifications/scheduled/route";

const notifications = vi.hoisted(() => ({
  getNotificationKeys: vi.fn(),
  sendScheduledNotifications: vi.fn(),
}));
vi.mock("@/features/notifications/server", () => notifications);

const SECRET = "the-cron-secret";
const ANN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function call(query = "", authorization: string | null = `Bearer ${SECRET}`) {
  const headers: Record<string, string> = authorization === null ? {} : { authorization };
  return POST(new NextRequest(`https://radia.test/api/notifications/scheduled${query}`, { method: "POST", headers }));
}

beforeEach(() => {
  notifications.getNotificationKeys.mockResolvedValue({ publicKey: "p", privateKey: "k", cronSecret: SECRET });
  notifications.sendScheduledNotifications.mockResolvedValue({ reveal: 3 });
});

describe("the timer's address", () => {
  it("refuses without the password, with a wrong one, or before notifications are set up", async () => {
    expect((await call("", null)).status).toBe(401);
    expect((await call("", "Bearer guess")).status).toBe(401);
    expect((await call("", SECRET)).status).toBe(401); // missing "Bearer "
    expect((await call("", `Bearer ${SECRET.slice(0, -1)}`)).status).toBe(401); // all but the last letter
    notifications.getNotificationKeys.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    expect(notifications.sendScheduledNotifications).not.toHaveBeenCalled();
  });

  it("sends whatever is due now, and says what it sent", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse("2026-12-06T03:05:00Z"));
    try {
      const response = await call();
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ reveal: 3 });
      expect(notifications.sendScheduledNotifications).toHaveBeenCalledWith(Date.parse("2026-12-06T03:05:00Z"), undefined);
    } finally {
      vi.useRealTimers();
    }
  });

  it("on the dev server, lets a test pretend it's another time and pick who gets it", async () => {
    await call(`?now=2026-12-06T03:05:00Z&only=${ANN},not-an-id`);
    expect(notifications.sendScheduledNotifications).toHaveBeenCalledWith(Date.parse("2026-12-06T03:05:00Z"), [ANN]);
  });

  it("ignores those test options on the live site", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await call(`?now=2020-01-01T00:00:00Z&only=${ANN}`);
    const [now, onlyFor] = notifications.sendScheduledNotifications.mock.calls[0];
    expect(now).not.toBe(Date.parse("2020-01-01T00:00:00Z"));
    expect(onlyFor).toBeUndefined();
  });

  it("answers 500 when sending fails, so nothing is assumed sent", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    notifications.sendScheduledNotifications.mockRejectedValue(new Error("database down"));
    const response = await call();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Something went wrong." });
  });
});
