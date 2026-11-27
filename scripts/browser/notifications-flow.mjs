// Walks through notifications (Stage 6) in the browser: the Settings
// section (turning them on and off for this device, the switches, the test
// button) and the friend-request notifications.
//
// Headless Edge can't reach a real notification service, so the page's
// push functions are swapped for pretend ones, and devices point at a
// pretend notification service on this computer, which decrypts what the
// app sends. Run against the local dev server (TEST database) only.
// Usage: node notifications-flow.mjs <project dir> <out dir>
import { createECDH, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { BASE, sleep, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
const ece = createRequire(join(projectDir, "package.json"))("http_ece");

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

const run = randomBytes(2).toString("hex");

// The pretend notification service.
const received = [];
const service = createServer((request, response) => {
  const chunks = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    received.push({ label: request.url.split("/").at(-1), body: Buffer.concat(chunks) });
    response.writeHead(201).end();
  });
});
await new Promise((resolve) => service.listen(0, "127.0.0.1", resolve));
const servicePort = service.address().port;

// A pretend device: its address at the pretend service, and its keys.
const devices = {};
function device(label) {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  devices[label] = {
    ecdh,
    endpoint: `http://127.0.0.1:${servicePort}/push/${label}`,
    p256dh: ecdh.getPublicKey("base64url"),
    auth: randomBytes(16).toString("base64url"),
  };
  return devices[label];
}
const read = (delivery) =>
  JSON.parse(
    ece
      .decrypt(delivery.body, { version: "aes128gcm", privateKey: devices[delivery.label].ecdh, authSecret: devices[delivery.label].auth })
      .toString("utf8"),
  );
// Waits until an async check comes out true (or gives up), and says which.
async function until(test, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await test()) return true;
    await sleep(300);
  }
  return false;
}
async function arrivalFor(label, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const delivery = received.find((item) => item.label === label);
    if (delivery) return read(delivery);
    await sleep(200);
  }
  return null;
}

// Swaps the page's push functions for pretend ones: asking says yes, and
// subscribing gives this device.
function pretendPush({ endpoint, p256dh, auth }) {
  return `(() => {
    let permission = "default";
    let subscribed = false;
    const subscription = {
      endpoint: ${JSON.stringify(endpoint)},
      expirationTime: null,
      toJSON() { return { endpoint: this.endpoint, expirationTime: null, keys: { p256dh: ${JSON.stringify(p256dh)}, auth: ${JSON.stringify(auth)} } }; },
      async unsubscribe() { subscribed = false; return true; },
    };
    Object.defineProperty(Notification, "permission", { get: () => permission, configurable: true });
    Notification.requestPermission = async () => (permission = "granted");
    PushManager.prototype.getSubscription = async function () { return subscribed ? subscription : null; };
    PushManager.prototype.subscribe = async function () { subscribed = true; return subscription; };
    window.__radiaPretendPush = { already: () => { permission = "granted"; subscribed = true; } };
  })();`;
}

try {
  await withEdge({ projectDir, outDir }, async (kit) => {
    if (process.env.RADIA_BASE_URL) throw new Error("Run this against the local dev server (test database) only.");
    const main = () => kit.evaluate(`document.querySelector("main")?.innerText ?? ""`);
    const state = () => kit.evaluate(`document.querySelector("[data-device-state]")?.dataset.deviceState ?? null`);
    const switchOn = (kind) => kit.evaluate(`document.querySelector('[data-switch="${kind}"]')?.getAttribute("aria-checked")`);
    const myDevices = async () =>
      ((await kit.admin.from("push_subscriptions").select("endpoint").eq("user_id", kit.userId)).data ?? []).map((row) => row.endpoint);
    const mySwitches = async () =>
      (await kit.admin.from("notification_settings").select("*").eq("user_id", kit.userId).maybeSingle()).data;

    // The service worker is there for everyone, logged in or not.
    {
      const response = await fetch(`${BASE}/sw.js`, { redirect: "manual" });
      const text = await response.text();
      check(
        "The service worker is served to anyone, never kept stale",
        response.status === 200 &&
          (response.headers.get("cache-control") ?? "").includes("no-cache") &&
          text.includes("showNotification") &&
          text.includes("notificationclick"),
        `${response.status} ${response.headers.get("cache-control")}`,
      );
    }

    // 1. Settings: turning them on and off for this device.
    const fcm = {
      endpoint: `https://fcm.googleapis.com/fcm/send/radia-ui-test-${run}`,
      p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
      auth: randomBytes(16).toString("base64url"),
    };
    const { identifier: firstPretend } = await kit.send("Page.addScriptToEvaluateOnNewDocument", { source: pretendPush(fcm) });
    await kit.goto("/settings", 6000);
    await kit.waitFor(`document.querySelector("[data-device-state]")?.dataset.deviceState === "off"`, 15000).catch(() => {});
    check(
      "Settings has Notifications, off on this device to start with",
      (await main()).includes("Notifications") && (await state()) === "off" && (await main()).includes("Turn on notifications"),
      String(await state()),
    );
    check(
      "The four switches are all on, with their times",
      (await switchOn("reminder")) === "true" &&
        (await switchOn("reveal")) === "true" &&
        (await switchOn("friend_request")) === "true" &&
        (await switchOn("request_accepted")) === "true" &&
        (await main()).includes("Sunday 10am, if you haven’t picked a song yet") &&
        (await main()).includes("Sunday 1pm, when everyone’s songs are out"),
    );
    await kit.shotFull("settings-off");
    await kit.clickText("main button", "Turn on notifications");
    await kit.waitFor(`document.querySelector("[data-device-state]")?.dataset.deviceState === "on"`, 20000).catch(() => {});
    check(
      "Turn on asks, then registers this device for you",
      (await state()) === "on" &&
        (await myDevices()).includes(fcm.endpoint) &&
        (await main()).includes("Notifications are on for this device.") &&
        (await main()).includes("Done! Tap “Send a test” to try one."),
      `${await state()} ${JSON.stringify(await myDevices())}`,
    );
    check(
      "...using Radia's service worker",
      await kit.evaluate(`navigator.serviceWorker.getRegistration().then((r) => Boolean(r?.active?.scriptURL.endsWith("/sw.js")))`),
    );
    await kit.shotFull("settings-on");
    await kit.clickText("main button", "Turn off on this device");
    await kit.waitFor(`document.querySelector("[data-device-state]")?.dataset.deviceState === "off"`, 15000).catch(() => {});
    check("Turn off forgets this device", (await state()) === "off" && !(await myDevices()).includes(fcm.endpoint));

    // 2. The switches are saved, and stay as you left them.
    await kit.clickText('[data-switch="reminder"]', "");
    check(
      "Switching off the Sunday reminder is saved",
      (await until(async () => (await mySwitches())?.reminder === false)) && (await mySwitches())?.reveal === true,
    );
    await kit.goto("/settings", 5000);
    await kit.waitFor(`Boolean(document.querySelector('[data-switch="reminder"]'))`, 15000).catch(() => {});
    check("...and is still off next time", (await switchOn("reminder")) === "false" && (await switchOn("reveal")) === "true");
    await kit.clickText('[data-switch="reminder"]', "");
    check("...and can go back on", await until(async () => (await mySwitches())?.reminder === true));

    // 3. The test button sends a notification to your devices.
    await kit.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: firstPretend });
    const mine = device("viewer");
    await kit.admin.from("push_subscriptions").insert({ endpoint: mine.endpoint, user_id: kit.userId, p256dh: mine.p256dh, auth: mine.auth });
    await kit.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `${pretendPush(mine)}; window.__radiaPretendPush.already();`,
    });
    await kit.goto("/settings", 5000);
    await kit.waitFor(`document.querySelector("[data-device-state]")?.dataset.deviceState === "on"`, 15000).catch(() => {});
    await kit.clickText("main button", "Send a test");
    const test = await arrivalFor("viewer");
    await kit.waitFor(`document.querySelector("main").innerText.includes("Sent!")`, 10000).catch(() => {});
    check(
      "Send a test sends one to this device",
      test?.body === "Notifications are working! This is how Radia will let you know." &&
        test.url === "/settings" &&
        (await main()).includes("Sent! It should pop up in a moment."),
      JSON.stringify(test),
    );

    // 4. Friend requests: the other person hears about it.
    const nova = await kit.createExtraPerson(`Nova Reed ${run}`, { friend: false });
    const novaDevice = device("nova");
    await kit.admin.from("push_subscriptions").insert({ endpoint: novaDevice.endpoint, user_id: nova.id, p256dh: novaDevice.p256dh, auth: novaDevice.auth });
    await kit.goto("/people", 5000);
    await kit
      .waitFor(`Object.keys(document.querySelector("#people-search") ?? {}).some((key) => key.startsWith("__reactProps"))`, 30000)
      .catch(() => {});
    await kit.click("#people-search");
    await kit.type(`nova reed ${run}`);
    await kit.waitFor(`Boolean(document.querySelector('[data-person="${nova.id}"]'))`, 15000).catch(() => {});
    await kit.clickText(`[data-person="${nova.id}"] button`, "Add friend");
    const asked = await arrivalFor("nova");
    check(
      "Sending a friend request notifies them: “Test Viewer sent you a friend request”",
      asked?.body === "Test Viewer sent you a friend request" && asked.url === "/people" && asked.title === "Radia",
      JSON.stringify(asked),
    );

    const orla = await kit.createExtraPerson(`Orla Finch ${run}`, { friend: false });
    const orlaDevice = device("orla");
    await kit.admin.from("push_subscriptions").insert({ endpoint: orlaDevice.endpoint, user_id: orla.id, p256dh: orlaDevice.p256dh, auth: orlaDevice.auth });
    await orla.client.rpc("send_friend_request", { p_person_id: kit.userId });
    await kit.goto("/people", 5000);
    await kit.clickText(`[data-request-from="${orla.id}"] button`, "Accept");
    const accepted = await arrivalFor("orla");
    check(
      "Accepting a request notifies them: “Test Viewer accepted your friend request”",
      accepted?.body === "Test Viewer accepted your friend request" && accepted.url === `/people/${kit.userId}`,
      JSON.stringify(accepted),
    );

    const pip = await kit.createExtraPerson(`Pip Hale ${run}`, { friend: false });
    const pipDevice = device("pip");
    await kit.admin.from("push_subscriptions").insert({ endpoint: pipDevice.endpoint, user_id: pip.id, p256dh: pipDevice.p256dh, auth: pipDevice.auth });
    await kit.admin.from("notification_settings").insert({ user_id: pip.id, friend_request: false });
    await kit.evaluate(`document.querySelector("#people-search").select()`);
    await kit.type(`pip hale ${run}`);
    await kit.waitFor(`Boolean(document.querySelector('[data-person="${pip.id}"]'))`, 15000).catch(() => {});
    await kit.clickText(`[data-person="${pip.id}"] button`, "Add friend");
    await kit.waitFor(`document.querySelector('[data-person="${pip.id}"]').innerText.includes("Requested")`, 15000).catch(() => {});
    check(
      "Someone who switched friend requests off isn't notified",
      (await arrivalFor("pip", 5000)) === null &&
        ((await kit.admin.from("friend_requests").select("to_id").eq("to_id", pip.id)).data ?? []).length === 1,
    );

    const problems = kit.takeProblems();
    check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
  });
} finally {
  service.close();
}

console.log(failures === 0 ? "\nAll notification checks passed." : `\n${failures} notification check(s) failed.`);
process.exitCode = failures ? 1 : 0;
