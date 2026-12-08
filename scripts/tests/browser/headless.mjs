// A small kit for browser checks: a headless Chrome or Edge at phone size,
// driven over its DevTools connection, logged in as a temporary test account
// on the TEST project, against the local dev server (npm run dev). From the
// code-reviewer's checks of the Feed position (December 2026).
//
// Temporary accounts start "radia-db-test-browser-". They're deleted
// afterwards, and if a run is interrupted, test:db removes them once they're
// over an hour old. Set RADIA_BROWSER to the browser's program file if it
// isn't found.

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { testSettings } from "../../lib/env-files.mjs";

export const BASE = "http://localhost:3000";
const PORT = 9341;
const EMAIL_PREFIX = "radia-db-test-browser-";
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const BROWSERS = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Google/Chrome/Application/chrome.exe"),
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  join(homedir(), "Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/microsoft-edge",
];

const isProgramFile = (path) => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

function findBrowser() {
  const chosen = process.env.RADIA_BROWSER;
  if (chosen) {
    if (!isProgramFile(chosen)) {
      throw new Error(
        `RADIA_BROWSER is set to ${chosen}, which isn't a program file. Set it to Chrome's or Edge's program ` +
          "(on a Mac, the file inside the app: …/Google Chrome.app/Contents/MacOS/Google Chrome).",
      );
    }
    return chosen;
  }
  const found = BROWSERS.find((path) => path && isProgramFile(path));
  if (!found) throw new Error("No Chrome or Edge found. Set RADIA_BROWSER to its program file.");
  return found;
}

// Stops early, before any test accounts are made, if nothing is answering.
async function checkDevServer() {
  try {
    await fetch(`${BASE}/login`, { redirect: "manual", signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new Error(`Nothing is answering at ${BASE}. Start npm run dev (on the weekly schedule) first.`);
  }
}

// Runs the scenario with a logged-in browser tab, then closes the browser and
// deletes the temporary accounts, even if the scenario fails. The browser
// and the dev server are checked first, so a problem with either never
// leaves accounts behind.
export async function withBrowser({ outDir = join(tmpdir(), "radia-browser-checks") } = {}, scenario) {
  const env = testSettings(); // stops if the test settings are missing or point at the live project
  const browserPath = findBrowser();
  await checkDevServer();
  await checkPortFree();
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const admin = createClient(url, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const profileDir = join(tmpdir(), `radia-browser-profile-${randomBytes(3).toString("hex")}`);
  const ids = [];
  let browserProcess;
  let browser;
  let finished = false;

  async function person(name) {
    const email = `${EMAIL_PREFIX}${randomBytes(4).toString("hex")}@example.com`;
    const password = randomBytes(24).toString("base64url");
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { display_name: name } });
    if (error) throw new Error(`Couldn't make the test account "${name}": ${error.message}`);
    ids.push(data.user.id);
    return { id: data.user.id, email, password };
  }

  try {
    // The browser starts before any accounts are made. If it can't start,
    // spawn either throws or reports an "error" event; both end the run here
    // (an unhandled event would skip the clean-up below).
    const cantStart = (error) => new Error(`Couldn't start the browser at ${browserPath}: ${error.message}`);
    try {
      browserProcess = spawn(browserPath, [
        "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profileDir}`, "--no-first-run",
        "--no-default-browser-check", "--disable-extensions", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required",
        // Edge on Windows otherwise starts a second copy of itself and exits,
        // so the browser started here couldn't be stopped at the end.
        "--edge-skip-compat-layer-relaunch",
        "about:blank",
      ], { stdio: "ignore" });
    } catch (error) {
      throw cantStart(error);
    }
    const failedToStart = new Promise((_, reject) => {
      browserProcess.once("error", (error) => reject(cantStart(error)));
    });
    browser = await Promise.race([connect(), failedToStart]);

    const viewer = await person("Test Viewer");
    const jar = new Map();
    const ssr = createServerClient(url, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
      cookies: {
        getAll: () => [...jar.values()].map(({ name, value }) => ({ name, value })),
        setAll: (cookies) => cookies.forEach((cookie) => jar.set(cookie.name, cookie)),
      },
    });
    const { error: loginError } = await ssr.auth.signInWithPassword({ email: viewer.email, password: viewer.password });
    if (loginError) throw new Error(`Couldn't log in as the test account: ${loginError.message}`);

    const { targetId } = await browser.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
    const send = (method, params) => browser.send(method, params, sessionId);
    const problems = [];
    browser.listen((message) => {
      if (message.sessionId !== sessionId) return;
      if (message.method === "Runtime.exceptionThrown") {
        problems.push(`exception: ${message.params.exceptionDetails.exception?.description?.slice(0, 300) ?? message.params.exceptionDetails.text}`);
      }
      if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
        problems.push(`console.error: ${message.params.args.map((arg) => arg.value ?? arg.description ?? "").join(" ").slice(0, 300)}`);
      }
    });
    await send("Page.enable");
    await send("Runtime.enable");
    await send("Network.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await send("Network.setCookies", {
      cookies: [...jar.values()].filter((cookie) => cookie.value).map(({ name, value }) => ({ name, value, url: BASE, path: "/", sameSite: "Lax" })),
    });
    const evaluate = async (expression) => {
      const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
      if (exceptionDetails) throw new Error(`page script: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
      return result.value;
    };
    const kit = {
      admin, viewer, person, send, evaluate, problems,
      async goto(path) {
        const loaded = browser.waitFor("Page.loadEventFired", sessionId, 90_000);
        await send("Page.navigate", { url: BASE + path });
        await loaded;
      },
      async waitFor(expression, timeoutMs = 20_000) {
        const started = Date.now();
        while (Date.now() - started < timeoutMs) {
          if (await evaluate(expression).catch(() => false)) return true;
          await sleep(150);
        }
        throw new Error(`timed out waiting for: ${expression}`);
      },
      // A real tap in the middle of an element, without scrolling to it.
      async tap(selectorExpression) {
        const box = await evaluate(`(() => { const e = ${selectorExpression}; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
        if (!box) throw new Error(`nothing to tap: ${selectorExpression}`);
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x, y: box.y });
        for (const type of ["mousePressed", "mouseReleased"]) {
          await send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
        }
      },
      async key(key, code, keyCode) {
        for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: keyCode });
      },
      async shot(name) {
        const { data } = await send("Page.captureScreenshot", { format: "png" });
        mkdirSync(outDir, { recursive: true });
        writeFileSync(join(outDir, `${name}.png`), Buffer.from(data, "base64"));
      },
    };
    await scenario(kit);
    finished = true;
  } finally {
    // Close the browser however the run ended (an open connection to it
    // would also keep this script from finishing), then make sure it's gone.
    if (browser) {
      await Promise.race([browser.send("Browser.close").catch(() => {}), sleep(3000)]);
      browser.close();
    }
    if (browserProcess && browserProcess.exitCode === null) browserProcess.kill();
    let deleted = 0;
    for (const id of ids) {
      const { error } = await admin.auth.admin.deleteUser(id);
      if (!error) deleted += 1;
    }
    console.log(`Removed ${deleted} of ${ids.length} temporary test accounts.`);
    await sleep(1000);
    try {
      rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    } catch {
      // The browser's leftover profile is in the system's temporary folder anyway.
    }
    if (deleted < ids.length) {
      const message = `${ids.length - deleted} temporary test account(s) couldn't be removed; test:db removes them once they're over an hour old.`;
      // Counts as a failure, but never hides the error that stopped the run.
      if (finished) throw new Error(message);
      console.error(message);
    }
  }
}

// Stops early if something already answers on the browser's port: most
// likely a browser left running by an earlier, interrupted run, which this
// run would otherwise end up driving.
async function checkPortFree() {
  const answered = await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(2000) }).then(
    () => true,
    () => false,
  );
  if (answered) {
    throw new Error(`Something is already using port ${PORT}, probably a headless browser left from an earlier run. Close it, then try again.`);
  }
}

async function connect() {
  let info;
  for (let attempt = 0; attempt < 80 && !info; attempt += 1) {
    try {
      info = await fetch(`http://127.0.0.1:${PORT}/json/version`).then((response) => response.json());
    } catch {
      await sleep(250);
    }
  }
  if (!info) throw new Error("The browser didn't start.");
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
    } else listeners.forEach((listener) => listener(message));
  };
  return {
    send(method, params = {}, sessionId) {
      const id = nextId++;
      socket.send(JSON.stringify({ id, method, params, sessionId }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    },
    listen(listener) {
      listeners.add(listener);
    },
    close() {
      socket.close();
    },
    waitFor(method, sessionId, timeout) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timed out waiting for ${method}`)), timeout);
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
