// Walks through the first-run setup (Stage 8) in the browser, pretending to
// be different phones and browsers:
//   - an iPhone in Safari: step 1 (Add to Home Screen), "Not now", "I've
//     added it", Esc, and "Show the setup again" from Settings;
//   - an iPhone in Instagram's browser: "Open in Safari" with "Copy link",
//     and the same notice on invite, log-in and sign-up pages;
//   - the iPhone Home Screen app: step 2 (notifications) through to the test
//     notification arriving, and the blocked path with "Done, check again";
//   - a computer, and Android (the install button, and the written steps);
//   - "reduce motion", a server that can't be reached, and signing up
//     straight into step 1.
// Headless Edge is none of these, so it's told what to pretend: its user
// agent, Home Screen mode, and pretend notification functions. Devices point
// at a pretend notification service on this computer, which decrypts what
// the app sends. Run against the local dev server (TEST database) only.
// Usage: node setup-flow.mjs <project dir> <out dir>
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

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const UA = {
  safari: `${IPHONE} Version/26.0 Mobile/15E148 Safari/604.1`,
  // The Home Screen app doesn't say "Safari/", like an app's browser.
  homeScreenApp: `${IPHONE} Mobile/15E148`,
  instagram: `${IPHONE} Mobile/22F76 Instagram 385.0.0.33.94 (iPhone15,3; iOS 18_5; en_GB; en-GB; scale=3.00; 1290x2796; 754398254; IABMV/1)`,
  android: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36",
};

// Pretends Radia was opened from the Home Screen.
const APP_MODE = `(() => {
  Object.defineProperty(Navigator.prototype, "standalone", { get: () => true, configurable: true });
  const original = window.matchMedia.bind(window);
  window.matchMedia = (query) =>
    /display-mode:\\s*standalone/.test(query)
      ? { matches: true, media: query, onchange: null, addListener() {}, removeListener() {},
          addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } }
      : original(query);
})();`;

// Swaps the page's notification functions for pretend ones that remember
// their state (in localStorage, so it lasts across reloads): asking gives
// "pretend:answer" (granted unless set), and subscribing gives this device.
function pretendPush({ endpoint, p256dh, auth }) {
  return `(() => {
    const read = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
    const write = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
    const subscription = {
      endpoint: ${JSON.stringify(endpoint)},
      expirationTime: null,
      toJSON() { return { endpoint: this.endpoint, expirationTime: null, keys: { p256dh: ${JSON.stringify(p256dh)}, auth: ${JSON.stringify(auth)} } }; },
      async unsubscribe() { write("pretend:subscribed", "no"); return true; },
    };
    Object.defineProperty(Notification, "permission", { get: () => read("pretend:permission", "default"), configurable: true });
    Notification.requestPermission = async () => {
      const answer = read("pretend:answer", "granted");
      write("pretend:permission", answer);
      write("pretend:asked", String(Number(read("pretend:asked", "0")) + 1));
      return answer;
    };
    PushManager.prototype.getSubscription = async function () {
      return read("pretend:subscribed", "no") === "yes" ? subscription : null;
    };
    PushManager.prototype.subscribe = async function () { write("pretend:subscribed", "yes"); return subscription; };
  })();`;
}

// Headless Edge makes its own offer to install Radia; this hides it, so the
// written steps can be checked. Pretend offers (marked "pretend") get through.
const NO_REAL_INSTALL_OFFER = `window.addEventListener("beforeinstallprompt", (event) => {
  if (!event.pretend) event.stopImmediatePropagation();
}, true);`;

// The pretend notification service, and a pretend device registered there.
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
const ecdh = createECDH("prime256v1");
ecdh.generateKeys();
const otherDevice = {
  endpoint: `http://127.0.0.1:${service.address().port}/push/other`,
  p256dh: ecdh.getPublicKey("base64url"),
  auth: randomBytes(16).toString("base64url"),
};
async function nextArrival(timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const delivery = received.shift();
    if (delivery) {
      return JSON.parse(
        ece.decrypt(delivery.body, { version: "aes128gcm", privateKey: ecdh, authSecret: otherDevice.auth }).toString("utf8"),
      );
    }
    await sleep(200);
  }
  return null;
}

const run = randomBytes(2).toString("hex");
// This phone's own (pretend) registration at Google's notification service.
// The app sends its test notification there too, which fails harmlessly.
const thisPhone = {
  endpoint: `https://fcm.googleapis.com/fcm/send/radia-ui-test-setup-${run}`,
  p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
  auth: randomBytes(16).toString("base64url"),
};
const signedUp = [];

try {
  await withEdge({ projectDir, outDir, firstRun: true }, async (kit) => {
    if (process.env.RADIA_BASE_URL) throw new Error("Run this against the local dev server (test database) only.");
    const main = () => kit.evaluate(`document.querySelector("main")?.innerText ?? ""`);
    const path = () => kit.evaluate("location.pathname");
    const step = () => kit.evaluate(`document.querySelector("dialog[open]")?.dataset.setupStep ?? null`);
    const windowText = () => kit.evaluate(`document.querySelector("dialog[open]")?.innerText ?? ""`);
    const waitForStep = (kind, timeoutMs = 20000) =>
      kit.waitFor(`document.querySelector("dialog[open]")?.dataset.setupStep === ${JSON.stringify(kind)}`, timeoutMs).catch(() => {});
    const waitForWindowText = (text, timeoutMs = 20000) =>
      kit.waitFor(`(document.querySelector("dialog[open]")?.innerText ?? "").includes(${JSON.stringify(text)})`, timeoutMs).catch(() => {});
    const waitForNoWindow = () => kit.waitFor(`!document.querySelector("dialog[open]")`, 10000).catch(() => {});
    // Home is usable: the stereo's button is what a tap in the middle hits.
    const homeUsable = () =>
      kit.evaluate(`(() => {
        const stereo = document.querySelector('main a[href="/pick"], main [aria-label="Choose your song for the next reveal"]');
        if (!stereo) return false;
        const r = stereo.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return Boolean(hit && (stereo === hit || stereo.contains(hit)));
      })()`);
    const shotWindow = async (name) => {
      await kit.shot(name);
      await kit.evaluate(`(() => { const d = document.querySelector("dialog[open]"); if (d) d.scrollTop = d.scrollHeight; return true; })()`);
      await sleep(200);
      await kit.shot(`${name}-bottom`);
      await kit.evaluate(`(() => { const d = document.querySelector("dialog[open]"); if (d) d.scrollTop = 0; return true; })()`);
    };
    async function pressEscape() {
      for (const type of ["keyDown", "keyUp"]) {
        await kit.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
      }
    }

    // What the page sends to the server (to see the device being saved).
    const sentBodies = [];
    kit.listen((message) => {
      if (message.method === "Network.requestWillBeSent" && message.params.request.postData) {
        sentBodies.push(message.params.request.postData);
      }
    });

    // Pretending to be another device: its user agent, plus extra scripts.
    const defaultAgent = await kit.evaluate("navigator.userAgent");
    let scripts = [];
    async function becomeDevice({ userAgent = defaultAgent, app = false, push = false, extra = null } = {}) {
      for (const identifier of scripts) await kit.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
      scripts = [];
      await kit.send("Emulation.setUserAgentOverride", { userAgent });
      for (const source of [app && APP_MODE, push && pretendPush(thisPhone), extra].filter(Boolean)) {
        scripts.push((await kit.send("Page.addScriptToEvaluateOnNewDocument", { source })).identifier);
      }
    }
    // A fresh start for this device: nothing remembered.
    const forgetEverything = () => kit.evaluate("(() => { localStorage.clear(); sessionStorage.clear(); return true; })()");
    // Opening Radia again later: "Not now" only lasts until then.
    const newVisit = () => kit.evaluate("(() => { sessionStorage.clear(); return true; })()");

    // Someone to add, and a group to join, for the invite pages.
    const ava = await kit.createExtraPerson(`Ava Setup ${run}`, { friend: false });
    const avaCode = (await kit.admin.from("personal_codes").select("code").eq("user_id", ava.id).single()).data.code;
    const { data: groupId } = await ava.client.rpc("create_group", { p_name: `Setup Crew ${run}` });
    const groupCode = (await kit.admin.from("groups").select("invite_code").eq("id", groupId).single()).data.invite_code;

    // 1. iPhone, in Safari: step 1.
    await kit.goto("/", 2000);
    await forgetEverything();
    await becomeDevice({ userAgent: UA.safari });
    await kit.goto("/", 3000);
    await waitForStep("home-screen");
    const iphoneStep = await windowText();
    check("An iPhone in Safari sees step 1: add Radia to the Home Screen", (await step()) === "home-screen" && iphoneStep.includes("Add Radia to your Home Screen"));
    check(
      "...saying why, and that it's step 1 of 2",
      iphoneStep.includes("Radia works best from your Home Screen: it opens like an app and can tell you when the songs drop.") &&
        iphoneStep.toUpperCase().includes("STEP 1 OF 2"),
    );
    check("...warning up front about logging in once more", iphoneStep.includes("you’ll log in once more inside the app, because it doesn’t share Safari’s login"));
    check(
      "...with the iPhone steps: ⋯, Share, Add to Home Screen, Open as Web App, Add",
      ["⋯", "Share", "Add to Home Screen", "Open as Web App", "Add", "Open Radia from your Home Screen and log in"].every((text) => iphoneStep.includes(text)),
    );
    check("...and both ways out: “I’ve added it” and “Not now”", iphoneStep.includes("I’ve added it") && iphoneStep.includes("Not now"));
    check(
      "...opening at the top, on its title",
      await kit.evaluate(`document.querySelector("dialog[open]").scrollTop === 0 && document.activeElement?.id === "setup-title"`),
    );
    check(
      "...as a window that covers the app (nothing behind it can be tapped)",
      !(await homeUsable()) && (await kit.evaluate(`document.querySelector("dialog[open]").matches(":modal")`)),
    );
    check(
      "...that animates in, unless motion is reduced",
      (await kit.evaluate(`getComputedStyle(document.querySelector("[data-setup-panel]")).animationName`)) === "rise-in",
    );
    await shotWindow("iphone-step1");

    await kit.clickText("dialog[open] button", "Not now");
    await waitForNoWindow();
    check("“Not now” closes it, and Home works", !(await step()) && (await homeUsable()) && (await main()).includes("What’s your song of the week?"));
    await kit.goto("/", 3000);
    check("...and it stays away for the rest of this visit", !(await step()));
    await newVisit();
    await kit.goto("/", 3000);
    await waitForStep("home-screen");
    check("...but comes back next time Radia is opened in the browser", (await step()) === "home-screen");

    await kit.clickText("dialog[open] button", "I’ve added it");
    await waitForNoWindow();
    await newVisit();
    await kit.goto("/", 3000);
    check("“I’ve added it” stops it showing in this browser", !(await step()) && (await homeUsable()));

    await kit.goto("/settings", 3000);
    check("Settings has “Show the setup again”", (await main()).includes("Set up this device") && (await main()).includes("Show the setup again"));
    await kit.clickText("main a", "Show the setup again");
    await kit.waitFor(`location.pathname === "/"`, 15000).catch(() => {});
    await waitForStep("home-screen");
    check(
      "...which opens it again, even though this device said it was done",
      (await step()) === "home-screen" && (await kit.evaluate("location.search")) === "",
      await kit.evaluate("location.href"),
    );
    await pressEscape();
    await waitForNoWindow();
    check("Esc closes it too (as “Not now”)", !(await step()) && (await homeUsable()));

    // 2. Reduce motion: the window just appears.
    await kit.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await forgetEverything();
    await kit.goto("/", 3000);
    await waitForStep("home-screen");
    check(
      "With “reduce motion” on, the window doesn't animate",
      (await step()) === "home-screen" &&
        (await kit.evaluate(`getComputedStyle(document.querySelector("[data-setup-panel]")).animationName`)) === "none",
    );
    await kit.send("Emulation.setEmulatedMedia", { features: [] });

    // 3. iPhone, in Instagram's browser.
    await forgetEverything();
    await becomeDevice({ userAgent: UA.instagram });
    await kit.goto("/", 3000);
    await waitForStep("home-screen");
    const inApp = await windowText();
    check(
      "In Instagram’s browser, step 1 says to open Radia in Safari instead",
      inApp.includes("Open Radia in Safari") && inApp.includes("You’re in Instagram’s browser") && inApp.includes("Open in Safari"),
    );
    check("...with “Copy link” and “Not now”", inApp.includes("Copy link") && inApp.includes("Not now"));
    await shotWindow("instagram-step1");
    await kit.browserSend("Browser.grantPermissions", {
      origin: new URL(BASE).origin,
      permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
    });
    await kit.clickText("dialog[open] button", "Copy link");
    await kit.waitFor(`(document.querySelector("dialog[open]")?.innerText ?? "").includes("Link copied")`, 5000).catch(() => {});
    const copied = await kit.evaluate("navigator.clipboard.readText().catch(() => null)");
    check(
      "“Copy link” copies Radia’s address",
      (await windowText()).includes("Link copied") && (copied === null || copied === `${BASE}/`),
      String(copied),
    );
    await kit.clickText("dialog[open] button", "Not now");
    await waitForNoWindow();
    check("...and “Not now” closes it", !(await step()) && (await homeUsable()));
    await kit.goto(`/add/${avaCode}`, 3000);
    await kit.waitFor(`Boolean(document.querySelector("[data-in-app-browser]"))`, 10000).catch(() => {});
    check(
      "An invite link in Instagram's browser also says to open it in Safari",
      (await kit.evaluate(`document.querySelector("[data-in-app-browser]")?.dataset.inAppBrowser`)) === "Instagram" &&
        (await main()).includes("Open this in Safari") &&
        (await main()).includes(`Add Ava Setup ${run} as a friend?`),
    );
    await kit.shotFull("instagram-invite");

    // 4. The iPhone Home Screen app: step 2, through to the test notification.
    await kit.admin.from("push_subscriptions").insert({ user_id: kit.userId, ...otherDevice });
    await kit.goto("/", 2000);
    await forgetEverything();
    await becomeDevice({ userAgent: UA.homeScreenApp, app: true, push: true });
    await kit.goto("/", 3000);
    await waitForStep("notifications");
    const ask = await windowText();
    check("In the Home Screen app, step 1 is skipped and step 2 shows: notifications", (await step()) === "notifications" && ask.includes("Turn on notifications"));
    check(
      "...saying what they'll get, when, and that it's step 2 of 2",
      ask.includes("10am on Sunday if you haven’t picked a song") &&
        ask.includes("1pm when the songs drop") &&
        ask.includes("friend requests") &&
        ask.toUpperCase().includes("STEP 2 OF 2"),
    );
    check("...and that the iPhone only asks once", ask.includes("Your iPhone only asks once, so tap Allow when it does."));
    check(
      "...without wrongly calling the app “Instagram’s browser” or similar",
      !ask.includes("browser") && !(await kit.evaluate(`Boolean(document.querySelector("[data-in-app-browser]"))`)),
    );
    await shotWindow("app-step2");
    sentBodies.length = 0;
    received.length = 0;
    await kit.clickText("dialog[open] button", "Turn on notifications");
    await waitForWindowText("You’re all set");
    const test = await nextArrival();
    check(
      "“Turn on notifications” asks once, then saves this phone",
      (await kit.evaluate(`localStorage.getItem("pretend:asked")`)) === "1" &&
        sentBodies.some((body) => body.includes(thisPhone.endpoint) && body.includes(thisPhone.auth)),
    );
    check(
      "...sends the usual test notification (it arrives)",
      test?.body === "Notifications are working! This is how Radia will let you know." && test.url === "/settings",
      JSON.stringify(test),
    );
    check(
      "...and says they're all set",
      (await windowText()).includes("We’ve sent you a test notification. It should pop up in a moment.") &&
        !(await windowText()).includes("Not now"),
    );
    await shotWindow("app-step2-done");
    await kit.clickText("dialog[open] button", "Start using Radia");
    await waitForNoWindow();
    check("“Start using Radia” lands on Home", !(await step()) && (await path()) === "/" && (await homeUsable()));
    await newVisit();
    await kit.goto("/", 4000);
    check("Next time, with notifications on, there's no setup", !(await step()));

    // 5. The Home Screen app with notifications blocked.
    await forgetEverything();
    await kit.evaluate(`(() => { localStorage.setItem("pretend:permission", "denied"); return true; })()`);
    await kit.goto("/", 3000);
    await waitForStep("notifications");
    const blocked = await windowText();
    check(
      "If notifications were refused, it shows how to allow them: Settings → Notifications → Radia",
      blocked.includes("Notifications are blocked") &&
        blocked.includes("Settings") &&
        blocked.includes("Tap Notifications, then Radia") &&
        blocked.includes("Allow Notifications") &&
        blocked.includes("Done, check again"),
    );
    await shotWindow("app-blocked");
    await kit.clickText("dialog[open] button", "Done, check again");
    await waitForWindowText("still blocked");
    check("“Done, check again” while still blocked says so", (await windowText()).includes("Notifications are still blocked."));
    await kit.evaluate(`(() => { localStorage.setItem("pretend:permission", "granted"); return true; })()`);
    received.length = 0;
    await kit.clickText("dialog[open] button", "Done, check again");
    await waitForWindowText("You’re all set");
    check(
      "...and once they're allowed, it turns them on and sends the test",
      (await windowText()).includes("You’re all set") && (await nextArrival())?.body === "Notifications are working! This is how Radia will let you know.",
    );
    await kit.clickText("dialog[open] button", "Start using Radia");
    await waitForNoWindow();

    // Saying "Don't Allow" when asked leads to the same help.
    await forgetEverything();
    await kit.evaluate(`(() => { localStorage.setItem("pretend:answer", "denied"); return true; })()`);
    await kit.goto("/", 3000);
    await waitForStep("notifications");
    await kit.clickText("dialog[open] button", "Turn on notifications");
    await waitForWindowText("Notifications are blocked");
    check("Saying no when asked shows how to allow them later", (await windowText()).includes("Notifications are blocked"));
    await kit.clickText("dialog[open] button", "Not now");
    await waitForNoWindow();
    check("...and “Not now” works there too", !(await step()) && (await homeUsable()));

    // 6. A computer: no step 1; step 2 without the iPhone bits.
    await forgetEverything();
    await becomeDevice({ push: true });
    await kit.goto("/", 3000);
    await waitForStep("notifications");
    const desktop = await windowText();
    check(
      "On a computer, it goes straight to notifications (no Home Screen step, no step numbers)",
      (await step()) === "notifications" && desktop.includes("Turn on notifications") && !desktop.toUpperCase().includes("STEP 2 OF 2"),
    );
    check("...without the iPhone's “only asks once”", !desktop.includes("only asks once"));
    await kit.shot("desktop-step2");
    await pressEscape();
    await waitForNoWindow();
    check("...and Esc closes it", !(await step()) && (await homeUsable()));

    // 7. Android, in Chrome: written steps, then the install button.
    await forgetEverything();
    await becomeDevice({ userAgent: UA.android, extra: NO_REAL_INSTALL_OFFER });
    await kit.goto("/", 3000);
    await waitForStep("home-screen");
    const androidSteps = await windowText();
    check(
      "On Android before Chrome offers to install, it shows the written steps",
      androidSteps.includes("Add Radia to your Home Screen") &&
        androidSteps.includes("⋮") &&
        androidSteps.includes("Install app") &&
        !androidSteps.includes("log in once more"),
    );
    await shotWindow("android-steps");
    await kit.evaluate(`(() => {
      const offer = new Event("beforeinstallprompt", { cancelable: true });
      offer.pretend = true;
      offer.prompt = () => { window.__pretendPrompted = (window.__pretendPrompted ?? 0) + 1; return Promise.resolve(); };
      offer.userChoice = Promise.resolve({ outcome: "accepted", platform: "web" });
      window.dispatchEvent(offer);
      return true;
    })()`);
    await waitForWindowText("Install Radia");
    check("When Chrome offers to install, an “Install Radia” button appears", (await windowText()).includes("Install Radia"));
    await kit.shot("android-install");
    await kit.clickText("dialog[open] button", "Install Radia");
    await waitForWindowText("Radia is installed");
    check(
      "...which opens Chrome's own install question, and then says it's installed",
      (await kit.evaluate("window.__pretendPrompted")) === 1 && (await windowText()).includes("Open it from your Home Screen to finish setting up."),
    );
    await kit.clickText("dialog[open] button", "Done");
    await waitForNoWindow();
    await newVisit();
    await kit.goto("/", 3000);
    check("...and after that, this browser doesn't ask again", !(await step()) && (await homeUsable()));

    // The installed Android app: step 2.
    await forgetEverything();
    await becomeDevice({ userAgent: UA.android, app: true, push: true });
    await kit.goto("/", 3000);
    await waitForStep("notifications");
    check(
      "In the installed Android app, step 2 shows",
      (await windowText()).toUpperCase().includes("STEP 2 OF 2") && !(await windowText()).includes("only asks once"),
    );
    await kit.clickText("dialog[open] button", "Not now");
    await waitForNoWindow();

    // 8. If something goes wrong (here, the server can't be reached when the
    // setup asks it for something), the setup stays away and the app works.
    await forgetEverything();
    await becomeDevice({ push: true });
    await kit.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
    const stopFailing = kit.listen((message) => {
      if (message.method !== "Fetch.requestPaused") return;
      const { requestId, request } = message.params;
      const serverAction = request.method === "POST" && Object.keys(request.headers).some((name) => name.toLowerCase() === "next-action");
      kit
        .send(serverAction ? "Fetch.failRequest" : "Fetch.continueRequest", serverAction ? { requestId, errorReason: "Failed" } : { requestId })
        .catch(() => {});
    });
    kit.takeProblems();
    await kit.goto("/", 6000);
    check("When the server can't be reached, the setup is skipped and Home works normally", !(await step()) && (await homeUsable()));
    stopFailing();
    await kit.send("Fetch.disable");
    const failureProblems = kit.takeProblems().filter((problem) => !/Failed to (load resource|fetch)|ERR_FAILED/.test(problem));
    check("...with no errors beyond the failed request itself", failureProblems.length === 0, failureProblems.join(" | "));

    const problems = kit.takeProblems();
    check("No browser errors or warnings while logged in", problems.length === 0, problems.join(" | "));

    // 9. Logged out: the in-app browser notice before signing up.
    await kit.send("Network.clearBrowserCookies");
    await becomeDevice({ userAgent: UA.instagram });
    await kit.goto(`/join/${groupCode}`, 4000);
    await kit.waitFor(`Boolean(document.querySelector("[data-in-app-browser]"))`, 10000).catch(() => {});
    check(
      "A group invite opened in Instagram’s browser goes to sign-up, saying to open it in Safari",
      (await path()) === "/signup" &&
        (await main()).includes("Open this in Safari") &&
        (await main()).includes("You’re in Instagram’s browser") &&
        (await main()).includes(`You’re joining Setup Crew ${run}`),
    );
    check("...with “Copy link”", (await kit.evaluate(`Boolean(document.querySelector("[data-in-app-browser] [data-copy-link]"))`)));
    await kit.shotFull("instagram-signup");
    await kit.goto("/login", 3000);
    await kit.waitFor(`Boolean(document.querySelector("[data-in-app-browser]"))`, 10000).catch(() => {});
    check("The log-in page says it too", (await main()).includes("Open this in Safari"));

    await becomeDevice({ userAgent: UA.homeScreenApp, app: true });
    await kit.goto("/login", 3000);
    await kit.waitFor(`Boolean(document.querySelector("[data-app-login-note]"))`, 10000).catch(() => {});
    check(
      "In the Home Screen app, log-in welcomes them (and doesn't mistake it for an app's browser)",
      (await main()).includes("Welcome to the Radia app! Log in once more to finish setting up.") &&
        !(await kit.evaluate(`Boolean(document.querySelector("[data-in-app-browser]"))`)),
    );
    await kit.shotFull("app-login");

    await becomeDevice({ userAgent: UA.safari });
    await kit.goto("/login", 3000);
    check(
      "In Safari, log-in shows neither",
      !(await kit.evaluate(`Boolean(document.querySelector("[data-in-app-browser]") || document.querySelector("[data-app-login-note]"))`)),
    );

    // 10. Signing up on an iPhone goes straight to step 1.
    await kit.goto("/", 1500);
    await forgetEverything();
    await kit.goto("/signup", 3000);
    const email = `radia-ui-test-setup-${run}@example.com`;
    await kit.click("input[name=displayName]");
    await kit.type("Setup Newcomer");
    await kit.click("input[name=email]");
    await kit.type(email);
    await kit.click("input[name=password]");
    await kit.type("a-long-test-password-setup");
    await kit.clickText("button[type=submit]", "Create account");
    await kit.waitFor(`location.pathname === "/"`, 30000).catch(() => {});
    const { data: listed } = await kit.admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const newcomer = listed.users.find((user) => user.email === email);
    if (newcomer) signedUp.push(newcomer.id);
    await waitForStep("home-screen");
    check("Signing up on an iPhone lands on Home with step 1 showing", (await path()) === "/" && (await step()) === "home-screen");

    const loggedOutProblems = kit.takeProblems();
    check("No browser errors or warnings while logged out", loggedOutProblems.length === 0, loggedOutProblems.join(" | "));

    for (const id of signedUp) await kit.admin.auth.admin.deleteUser(id);
  });
} finally {
  service.close();
}

console.log(failures === 0 ? "\nAll first-run setup checks passed." : `\n${failures} first-run setup check(s) failed.`);
process.exitCode = failures ? 1 : 0;
