// A small kit for driving Radia in headless Microsoft Edge (or Google
// Chrome), logged in as a temporary test account (deleted afterwards). Used
// by the scenario scripts.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";

// The browser to drive: Edge, or Chrome, wherever it's installed on Windows,
// a Mac or Linux. RADIA_BROWSER=<path> picks another one.
const BROWSERS = [
  process.env.RADIA_BROWSER,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/microsoft-edge",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);
const EDGE = BROWSERS.find((path) => existsSync(path));
const PORT = 9333;
export const BASE = process.env.RADIA_BASE_URL ?? "http://localhost:3000";
const PREFIX = "radia-ui-test-";

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The first Spotify search result for a query, shaped like a picks row.
// Needs process.env to be loaded (withEdge does that).
export async function spotifyPick(query) {
  const token = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${process.env.SPOTIFY_CLIENT_ID}:${process.env.SPOTIFY_CLIENT_SECRET}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  }).then((response) => response.json());
  const search = await fetch(
    `https://api.spotify.com/v1/search?${new URLSearchParams({ q: query, type: "track", market: "AU", limit: "1" })}`,
    { headers: { Authorization: `Bearer ${token.access_token}` } },
  ).then((response) => response.json());
  const track = search.tracks.items[0];
  return {
    spotify_track_id: track.id,
    track_name: track.name,
    artist_name: track.artists.map((artist) => artist.name).join(", "),
    album_name: track.album.name,
    album_art_url: track.album.images[0]?.url ?? null,
    spotify_url: track.external_urls.spotify,
  };
}

// Loads the settings for whichever copy of Radia is being tested: the live
// site uses .env.local (live database); the local dev server uses
// .env.development.local first (test database), like `npm run dev` does.
export function loadRadiaEnv(projectDir) {
  const read = (name) => {
    const file = join(projectDir, name);
    return existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  };
  const live = read(".env.local");
  const env = process.env.RADIA_BASE_URL ? live : { ...live, ...read(".env.development.local") };
  Object.assign(process.env, env);
  console.log(`(using the ${env.NEXT_PUBLIC_SUPABASE_URL === live.NEXT_PUBLIC_SUPABASE_URL ? "LIVE" : "TEST"} database, site ${BASE})`);
}

// The first-run setup (Home Screen and notifications) would cover Home in
// every walk-through, so the kit presses its "Not now" for them, the same
// way the app does (sessionStorage; see src/lib/first-run.ts). The setup's
// own walk-throughs pass { firstRun: true } to see it.
const SETUP_SNOOZE = `try {
  if (location.origin === ${JSON.stringify(new URL(BASE).origin)}) sessionStorage.setItem("radia:setup:snoozed", String(Date.now()));
} catch (error) {}`;

export async function withEdge({ projectDir, outDir, displayName = "Test Viewer", firstRun = false }, scenario) {
  if (!EDGE) throw new Error("Couldn't find Microsoft Edge or Google Chrome. Install one, or set RADIA_BROWSER to a browser's path.");
  loadRadiaEnv(projectDir);
  const requireFromProject = createRequire(join(projectDir, "package.json"));
  const load = (name) => import(pathToFileURL(requireFromProject.resolve(name)).href);
  const { createClient } = await load("@supabase/supabase-js");
  const { createServerClient } = await load("@supabase/ssr");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  mkdirSync(outDir, { recursive: true });
  const profileDir = join(outDir, `edge-profile-${randomBytes(3).toString("hex")}`);
  let userId;
  let edge;
  const extraUserIds = [];

  // Another temporary person, logged in with their own Supabase client
  // (so the database's rules apply to them). Deleted at the end.
  // Since friends and groups (Stage 3), people only see each other when
  // connected, so by default they're made the test viewer's friend.
  // Pass { friend: false } for a stranger.
  async function createExtraPerson(name, { friend = true } = {}) {
    const email = `${PREFIX}${randomBytes(3).toString("hex")}@example.com`;
    const password = randomBytes(24).toString("base64url");
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: name },
    });
    if (error) throw new Error(`Couldn't create ${name}: ${error.message}`);
    extraUserIds.push(data.user.id);
    const client = createClient(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, storageKey: `extra-${data.user.id}` },
    });
    const { error: logInError } = await client.auth.signInWithPassword({ email, password });
    if (logInError) throw new Error(`Couldn't log in as ${name}: ${logInError.message}`);
    if (friend) {
      const { error: friendError } = await admin.from("friendships").insert([
        { user_id: userId, friend_id: data.user.id },
        { user_id: data.user.id, friend_id: userId },
      ]);
      if (friendError) throw new Error(`Couldn't make ${name} a friend: ${friendError.message}`);
    }
    return { id: data.user.id, client };
  }

  try {
    // Leftovers from earlier runs that stopped part-way. Only ones over an
    // hour old: the test project is shared, and newer ones may belong to
    // someone else's run that's still going.
    const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    for (const user of list?.users ?? []) {
      const stale = Date.now() - Date.parse(user.created_at) > 60 * 60 * 1000;
      if (user.email?.startsWith(PREFIX) && stale) await admin.auth.admin.deleteUser(user.id);
    }

    const email = `${PREFIX}${randomBytes(3).toString("hex")}@example.com`;
    const password = randomBytes(24).toString("base64url");
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: displayName },
    });
    if (createError) throw new Error(`Couldn't create the test account: ${createError.message}`);
    userId = created.user.id;

    const cookieJar = new Map();
    const ssr = createServerClient(url, publishableKey, {
      cookies: {
        getAll: () => [...cookieJar.values()].map(({ name, value }) => ({ name, value })),
        setAll: (cookies) => cookies.forEach((cookie) => cookieJar.set(cookie.name, cookie)),
      },
    });
    const { error: logInError } = await ssr.auth.signInWithPassword({ email, password });
    if (logInError) throw new Error(`Couldn't log in: ${logInError.message}`);

    edge = spawn(
      EDGE,
      [
        "--headless=new",
        `--remote-debugging-port=${PORT}`,
        `--user-data-dir=${profileDir}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--hide-scrollbars",
        "about:blank",
      ],
      { stdio: "ignore" },
    );
    const browser = await connect();
    const { targetId } = await browser.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
    const send = (method, params) => browser.send(method, params, sessionId);

    const problems = [];
    browser.listen((message) => {
      if (message.sessionId !== sessionId) return;
      if (message.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(message.params.type)) {
        problems.push(`console.${message.params.type}: ${message.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)}`);
      }
      if (message.method === "Runtime.exceptionThrown") {
        problems.push(`exception: ${message.params.exceptionDetails.exception?.description?.slice(0, 300) ?? message.params.exceptionDetails.text}`);
      }
      if (message.method === "Log.entryAdded" && ["error", "warning"].includes(message.params.entry.level)) {
        problems.push(`log.${message.params.entry.level}: ${message.params.entry.text.slice(0, 200)} ${message.params.entry.url ?? ""}`);
      }
      // Answer "OK" to confirm() questions such as "Delete this comment?".
      if (message.method === "Page.javascriptDialogOpening") {
        dialogs.push(message.params.message);
        browser.send("Page.handleJavaScriptDialog", { accept: true }, sessionId).catch(() => {});
      }
    });
    const dialogs = [];

    await send("Page.enable");
    await send("Runtime.enable");
    await send("Log.enable");
    await send("Network.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    if (!firstRun) await send("Page.addScriptToEvaluateOnNewDocument", { source: SETUP_SNOOZE });
    await send("Network.setCookies", {
      cookies: [...cookieJar.values()]
        .filter((cookie) => cookie.value)
        .map(({ name, value }) => ({ name, value, url: BASE, path: "/", sameSite: "Lax" })),
    });

    const evaluate = async (expression) => {
      const { result, exceptionDetails } = await send("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (exceptionDetails) throw new Error(`Page script failed: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
      return result.value;
    };

    // The questions asked in Radia's own "Are you sure?" sheets ({ title, message }).
    const confirms = [];

    const kit = {
      admin,
      userId,
      problems,
      dialogs,
      confirms,
      send,
      // For the browser as a whole (such as granting permissions).
      browserSend: (method, params) => browser.send(method, params),
      // Hears the page's events, such as network requests ("Network.requestWillBeSent").
      // Returns a function that stops listening.
      listen: (listener) =>
        browser.listen((message) => {
          if (message.sessionId === sessionId) listener(message);
        }),
      evaluate,
      createExtraPerson,
      async shotFull(name) {
        const metrics = await send("Page.getLayoutMetrics");
        const height = Math.ceil(metrics.cssContentSize.height);
        const { data } = await send("Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: true,
          clip: { x: 0, y: 0, width: 390, height, scale: 1 },
        });
        const file = join(outDir, `${name}.png`);
        writeFileSync(file, Buffer.from(data, "base64"));
        return file;
      },
      async goto(path, settleMs = 3000) {
        const loaded = browser.waitFor("Page.loadEventFired", sessionId, 60000);
        await send("Page.navigate", { url: BASE + path });
        await loaded;
        await sleep(settleMs);
      },
      async shot(name) {
        const { data } = await send("Page.captureScreenshot", { format: "png" });
        const file = join(outDir, `${name}.png`);
        writeFileSync(file, Buffer.from(data, "base64"));
        return file;
      },
      async waitFor(expression, timeoutMs = 10000) {
        const started = Date.now();
        while (Date.now() - started < timeoutMs) {
          if (await evaluate(expression).catch(() => false)) return true;
          await sleep(200);
        }
        throw new Error(`Timed out waiting for: ${expression}`);
      },
      async click(selector) {
        const box = await evaluate(`(() => {
          const element = document.querySelector(${JSON.stringify(selector)});
          if (!element) return null;
          element.scrollIntoView({ block: "center" });
          const r = element.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        })()`);
        if (!box) throw new Error(`Nothing to click for ${selector}`);
        for (const type of ["mousePressed", "mouseReleased"]) {
          await send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
        }
      },
      // Clicks the visible element matching the selector whose text includes
      // `text`, once React has made it interactive (the dev server can be slow).
      async clickText(selector, text) {
        const find = `[...document.querySelectorAll(${JSON.stringify(selector)})].find(
          (candidate) => candidate.checkVisibility() && candidate.textContent.trim().includes(${JSON.stringify(text)}),
        )`;
        await kit
          .waitFor(`(() => { const e = ${find}; return Boolean(e) && Object.keys(e).some((key) => key.startsWith("__reactProps")); })()`, 30000)
          .catch(() => {});
        const box = await evaluate(`(() => {
          const element = ${find};
          if (!element) return null;
          element.scrollIntoView({ block: "center" });
          const r = element.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        })()`);
        if (!box) throw new Error(`Nothing to click: ${selector} "${text}"`);
        for (const type of ["mousePressed", "mouseReleased"]) {
          await send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
        }
      },
      async type(text) {
        await send("Input.insertText", { text });
      },
      async press(key) {
        const codes = { Enter: 13, Backspace: 8 };
        for (const type of ["keyDown", "keyUp"]) {
          await send("Input.dispatchKeyEvent", {
            type,
            key,
            code: key,
            windowsVirtualKeyCode: codes[key],
            ...(key === "Enter" && type === "keyDown" ? { text: "\r" } : {}),
          });
        }
      },
      takeProblems() {
        return problems.splice(0, problems.length);
      },
      // Answers Radia's own "Are you sure?" sheet: waits for it, notes its
      // question (in kit.confirms), and taps the button to go ahead. Give a
      // name to save a screenshot of it first.
      async confirmSheet(shotName) {
        const ready = `!!document.querySelector("dialog[open] [data-confirm-sheet] [data-confirm]")`;
        await kit.waitFor(ready, 15000);
        await sleep(500); // let it slide up
        confirms.push(
          await evaluate(`(() => {
            const sheet = document.querySelector("dialog[open] [data-confirm-sheet]").closest("dialog");
            return { title: sheet.querySelector("h2")?.innerText ?? "", message: sheet.querySelector("[data-confirm-sheet] p")?.innerText ?? "" };
          })()`),
        );
        if (shotName) await kit.shot(shotName);
        await kit.click("dialog[open] [data-confirm-sheet] [data-confirm]");
      },
      // Picks files for an <input type="file">, as if chosen in the file dialog.
      async chooseFiles(selector, paths) {
        const { root } = await send("DOM.getDocument", { depth: 1 });
        const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector });
        if (!nodeId) throw new Error(`No file input for ${selector}`);
        await send("DOM.setFileInputFiles", { nodeId, files: paths });
      },
    };

    await scenario(kit);
    await browser.send("Browser.close").catch(() => {});
  } finally {
    if (edge && edge.exitCode === null) edge.kill();
    // Photos aren't deleted with an account, so remove the test accounts' first.
    for (const id of [userId, ...extraUserIds].filter(Boolean)) {
      const { data: files } = await admin.storage.from("avatars").list(id);
      if (files?.length) await admin.storage.from("avatars").remove(files.map((file) => `${id}/${file.name}`));
    }
    for (const id of extraUserIds) await admin.auth.admin.deleteUser(id);
    if (extraUserIds.length) console.log(`${extraUserIds.length} extra test account(s) deleted.`);
    if (userId) {
      const { error } = await admin.auth.admin.deleteUser(userId);
      console.log(error ? `Couldn't delete the test account: ${error.message}` : "Test account deleted.");
    }
    await sleep(1000);
    try {
      rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    } catch {
      // Edge sometimes holds files a little longer; it's only scratch space.
    }
  }
}

async function connect() {
  let info;
  for (let attempt = 0; attempt < 60 && !info; attempt += 1) {
    try {
      info = await fetch(`http://127.0.0.1:${PORT}/json/version`).then((response) => response.json());
    } catch {
      await sleep(250);
    }
  }
  if (!info) throw new Error("Edge didn't start.");
  const socket = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let nextId = 1;
  const pending = new Map();
  const listeners = new Set();
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    } else {
      listeners.forEach((listener) => listener(message));
    }
  };
  return {
    send(method, params = {}, sessionId) {
      const id = nextId++;
      socket.send(JSON.stringify({ id, method, params, sessionId }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    },
    // Returns a function that stops listening.
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    waitFor(method, sessionId, timeout) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${method}`)), timeout);
        const listener = (message) => {
          if (message.method === method && message.sessionId === sessionId) {
            clearTimeout(timer);
            listeners.delete(listener);
            resolve(message.params);
          }
        };
        listeners.add(listener);
      });
    },
  };
}
