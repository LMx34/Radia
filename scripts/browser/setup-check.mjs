// The first-run setup (Stage 8), checked on the real site without changing
// anything there: it only looks and closes. As an iPhone in Safari (step 1),
// in Instagram's browser (log-in and sign-up say to open Safari), and in the
// Home Screen app (step 2 appears; it's closed without turning anything on).
// The full walk-through, including turning notifications on, is setup-flow
// (test database only).
// Usage: RADIA_BASE_URL=https://radia-omega.vercel.app node setup-check.mjs <project dir> <out dir>
import { BASE, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const SAFARI = `${IPHONE} Version/26.0 Mobile/15E148 Safari/604.1`;
const HOME_SCREEN_APP = `${IPHONE} Mobile/15E148`;
const INSTAGRAM = `${IPHONE} Mobile/22F76 Instagram 385.0.0.33.94 (iPhone15,3; iOS 18_5; en_GB; en-GB; scale=3.00; 1290x2796; 754398254; IABMV/1)`;
const APP_MODE = `Object.defineProperty(Navigator.prototype, "standalone", { get: () => true, configurable: true });`;

await withEdge({ projectDir, outDir, firstRun: true }, async (kit) => {
  const main = () => kit.evaluate(`document.querySelector("main")?.innerText ?? ""`);
  const step = () => kit.evaluate(`document.querySelector("dialog[open]")?.dataset.setupStep ?? null`);
  const windowText = () => kit.evaluate(`document.querySelector("dialog[open]")?.innerText ?? ""`);
  const waitForStep = (kind) =>
    kit.waitFor(`document.querySelector("dialog[open]")?.dataset.setupStep === ${JSON.stringify(kind)}`, 20000).catch(() => {});
  const waitForNoWindow = () => kit.waitFor(`!document.querySelector("dialog[open]")`, 10000).catch(() => {});

  // An iPhone in Safari: step 1, and "Not now".
  await kit.send("Emulation.setUserAgentOverride", { userAgent: SAFARI });
  await kit.goto("/", 4000);
  await waitForStep("home-screen");
  const iphone = await windowText();
  check(
    "On the live site, an iPhone in Safari sees step 1 with the iPhone steps",
    iphone.includes("Add Radia to your Home Screen") && iphone.includes("Open as Web App") && iphone.includes("log in once more"),
  );
  await kit.shot("live-iphone-step1");
  await kit.clickText("dialog[open] button", "Not now");
  await waitForNoWindow();
  check("...and “Not now” closes it, showing Home", !(await step()) && (await main()).includes("What’s your song of the week?"));

  // The Home Screen app: step 2 appears (and is closed, changing nothing).
  const { identifier } = await kit.send("Page.addScriptToEvaluateOnNewDocument", { source: APP_MODE });
  await kit.send("Emulation.setUserAgentOverride", { userAgent: HOME_SCREEN_APP });
  await kit.evaluate("(() => { sessionStorage.clear(); return true; })()");
  await kit.goto("/", 4000);
  await waitForStep("notifications");
  check(
    "In the Home Screen app, step 2 (notifications) appears instead",
    (await step()) === "notifications" && /Turn on notifications|Notifications are blocked/.test(await windowText()),
  );
  await kit.shot("live-app-step2");
  await kit.clickText("dialog[open] button", "Not now");
  await waitForNoWindow();
  check("...and “Not now” closes it", !(await step()));
  await kit.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });

  // Logged out in Instagram's browser: sign-up and log-in say to open Safari.
  await kit.send("Network.clearBrowserCookies");
  await kit.send("Emulation.setUserAgentOverride", { userAgent: INSTAGRAM });
  await kit.goto("/signup", 4000);
  await kit.waitFor(`Boolean(document.querySelector("[data-in-app-browser]"))`, 10000).catch(() => {});
  check(
    "Sign-up in Instagram’s browser says to open it in Safari, with “Copy link”",
    (await main()).includes("Open this in Safari") &&
      (await kit.evaluate(`Boolean(document.querySelector("[data-in-app-browser] [data-copy-link]"))`)),
  );
  await kit.shotFull("live-instagram-signup");
  await kit.goto("/login", 4000);
  await kit.waitFor(`Boolean(document.querySelector("[data-in-app-browser]"))`, 10000).catch(() => {});
  check("...and so does log-in", (await main()).includes("Open this in Safari"));

  const problems = kit.takeProblems();
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
  console.log(`(site: ${BASE})`);
});

console.log(failures === 0 ? "\nAll live setup checks passed." : `\n${failures} live setup check(s) failed.`);
process.exitCode = failures ? 1 : 0;
