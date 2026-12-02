// Shared by the notification tests: a fresh copy of the notification code
// (its keys are kept between calls, so each test starts again), real keys
// for it to sign with, and devices for it to send to.
import { createECDH, randomBytes } from "node:crypto";
import { vi } from "vitest";
import webpush from "web-push";
import { fake } from "../support/fake-supabase";

const vapid = webpush.generateVAPIDKeys();
export const CRON_SECRET = "cron-secret-for-tests";

export const keysRow = {
  vapid_public_key: vapid.publicKey,
  vapid_private_key: vapid.privateKey,
  cron_secret: CRON_SECRET,
};

// A new copy of the notification code (so no keys are remembered yet), and
// the fake Supabase it talks to (the same one setup.ts gives every test).
export async function loadNotifications() {
  vi.resetModules();
  const server = await import("@/features/notifications/server");
  return { server, fake: fake() };
}

// A device as the database stores it, with real encryption keys, whose
// notification service lives at https://push.test/<label>.
export function device(label: string, userId: string) {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return {
    endpoint: `https://push.test/${label}`,
    p256dh: ecdh.getPublicKey().toString("base64url"),
    auth: randomBytes(16).toString("base64url"),
    user_id: userId,
  };
}

// Pretends to be the notification services: `statuses` says what each
// device's service answers (201 if not listed), and "throw" makes it fail.
export function fakePushServices(statuses: Record<string, number | "throw"> = {}) {
  const fetchMock = vi.fn(async (url: string) => {
    const label = String(url).split("/").at(-1) ?? "";
    const status = statuses[label] ?? 201;
    if (status === "throw") throw new Error("network down");
    return new Response(status >= 400 ? "nope" : null, { status });
  });
  vi.stubGlobal("fetch", fetchMock);
  return {
    fetchMock,
    reached: () => fetchMock.mock.calls.map(([url]) => String(url).split("/").at(-1)),
    headersFor: (label: string) => {
      const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith(`/${label}`)) as unknown as
        | [string, RequestInit]
        | undefined;
      return (call?.[1].headers ?? {}) as Record<string, string>;
    },
  };
}
