// The push notification when a weekly report is published (sendReportReady in
// src/features/notifications/server.ts): to admins' devices only, whatever
// their switches say.
import { beforeEach, expect, it, vi } from "vitest";
import { fakePushServices, keysRow, loadNotifications } from "../notifications/helpers";
import { readableDevice, sentTo } from "../notifications/read-push";

const ADA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTTO = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const HEADLINE = "Three in four people picked a song this week.";

async function ready() {
  const loaded = await loadNotifications();
  const devices = [readableDevice("ada-phone", ADA), readableDevice("ada-laptop", ADA), readableDevice("otto-phone", OTTO)];
  loaded.fake.answer("rpc:notification_keys", { data: [keysRow] });
  loaded.fake.answer("table:admins", { data: [{ user_id: ADA }, { user_id: OTTO }] });
  loaded.fake.answer("table:push_subscriptions", { data: devices.map(({ row }) => row) });
  // Otto has switched every kind off.
  loaded.fake.answer("table:notification_settings", { data: [{ user_id: OTTO, reminder: false, reveal: false, friend_request: false, request_accepted: false, comment: false, golden_record: false, mix: false }] });
  return { ...loaded, devices, push: fakePushServices() };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

it("says the report is ready, with its headline, and opens it", async () => {
  const { server, devices, push } = await ready();
  await server.sendReportReady("2027-01-03", HEADLINE);
  const message = sentTo(push.fetchMock, devices[0]) as { title: string; body: string; url: string } | undefined;
  expect(message).toMatchObject({ url: "/admin/agents/reports/2027-01-03" });
  expect(`${message?.title} ${message?.body}`).toContain("The weekly report is ready");
  expect(message?.body).toContain(HEADLINE);
});

it("goes once to each of the admins' devices, whatever they've switched off, and says how many", async () => {
  const { server, push } = await ready();
  expect(await server.sendReportReady("2027-01-03", HEADLINE)).toBe(3);
  expect(push.reached().sort()).toEqual(["ada-laptop", "ada-phone", "otto-phone"]);
});

it("asks for the admins' devices, and nobody else's", async () => {
  const { server, fake } = await ready();
  await server.sendReportReady("2027-01-03", HEADLINE);
  expect(fake.argsOf("table:push_subscriptions", "in")).toEqual(["user_id", [ADA, OTTO]]);
});

it("goes to nobody when there are no admins, never to everybody", async () => {
  const { server, fake, push } = await ready();
  expect(await server.sendReportReady("2027-01-03", HEADLINE)).toBe(3);
  push.fetchMock.mockClear();
  fake.answer("table:admins", { data: [] });
  expect(await server.sendReportReady("2027-01-03", HEADLINE)).toBe(0);
  expect(push.reached()).toEqual([]);
});
