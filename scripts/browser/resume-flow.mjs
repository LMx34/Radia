// Checks picking up where you left off, in the Home Screen app. Radia notes
// the page (in a cookie that lasts 30 minutes) and the post at the top of
// the screen as you scroll. When it opens on Home while the cookie is there
// (as iOS can do after you've been in Spotify), the server sends it
// straight back to that page, which scrolls back to the same post, without
// replaying the reveal. It stays on Home if you were last on Home, after 30
// minutes, and in a browser tab (which keeps its own place).
// Run against the local dev server (TEST database).
// Usage: node resume-flow.mjs <project dir> <out dir>
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { BASE, sleep, spotifyPick, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
const { weeklyTimesAround } = await import(pathToFileURL(join(projectDir, "src/features/reveal/weekly-time.ts")).href);
const { REVEAL_SCHEDULE } = await import(pathToFileURL(join(projectDir, "src/config.ts")).href);

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

// Pretends Radia was opened from the Home Screen (as in setup-flow.mjs).
const APP_MODE = `(() => {
  Object.defineProperty(Navigator.prototype, "standalone", { get: () => true, configurable: true });
  const original = window.matchMedia.bind(window);
  window.matchMedia = (query) =>
    /display-mode:\\s*standalone/.test(query)
      ? { matches: true, media: query, onchange: null, addListener() {}, removeListener() {},
          addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } }
      : original(query);
})();`;

await withEdge({ projectDir, outDir }, async (kit) => {
  if (process.env.RADIA_BASE_URL) throw new Error("Run this against the local dev server (test database) only.");
  const { previous } = weeklyTimesAround(Date.now(), REVEAL_SCHEDULE);

  // Four posts on the Feed, so there's somewhere to scroll to.
  const people = [
    await kit.createExtraPerson("Sam Test"),
    await kit.createExtraPerson("Alex Test"),
    await kit.createExtraPerson("Robin Test"),
  ];
  const ids = [];
  const queries = ["Dreams Fleetwood Mac", "Golden Hour JVKE", "Dancing Queen ABBA", "Mr. Brightside"];
  for (const [index, userId] of [...people.map((person) => person.id), kit.userId].entries()) {
    const { data, error } = await kit.admin
      .from("picks")
      .insert({ ...(await spotifyPick(queries[index])), user_id: userId, reveal_at: new Date(previous).toISOString() })
      .select("id")
      .single();
    if (error) throw new Error(`Couldn't add a pick: ${error.message}`);
    ids.push(data.id);
    await sleep(50); // keep their order distinct
  }
  const third = ids[2];

  const { identifier } = await kit.send("Page.addScriptToEvaluateOnNewDocument", { source: APP_MODE });
  const place = () => kit.evaluate(`JSON.parse(localStorage.getItem("radia:resume") || "null")`);
  const path = () => kit.evaluate("location.pathname + location.search");
  const topOf = (id) => kit.evaluate(`Math.round(document.querySelector('article[data-post="${id}"]')?.getBoundingClientRect().top ?? -9999)`);
  const cookie = async () => (await kit.send("Network.getCookies", { urls: [BASE] })).cookies.find((c) => c.name === "radia-resume") ?? null;

  // 1. Scrolling the Feed notes where you are.
  await kit.goto("/feed", 5000);
  await kit.evaluate(`window.scrollTo(0, document.querySelector('article[data-post="${third}"]').getBoundingClientRect().top + scrollY - 150)`);
  await sleep(1000);
  const noted = await place();
  check(
    "In the Home Screen app, scrolling the Feed notes the post at the top of the screen",
    noted?.path === "/feed" && noted.postId === third && Math.abs(noted.postOffset - 150) <= 2,
    JSON.stringify(noted),
  );
  const note = await cookie();
  const minutesLeft = note ? (note.expires * 1000 - Date.now()) / 60000 : 0;
  check(
    "...and the page, in a cookie that lasts 30 minutes",
    Boolean(note) && decodeURIComponent(note.value) === "/feed" && minutesLeft > 29 && minutesLeft <= 30.1,
    `${note?.value}, ${minutesLeft.toFixed(1)} min`,
  );

  // 2. Opened on Home (as iOS can do): straight back to the same post.
  await kit.goto("/", 5000);
  await kit.waitFor(`location.pathname === "/feed" && !!document.querySelector('article[data-post="${third}"]')`, 15000).catch(() => {});
  await sleep(1500);
  check("Opened on Home within 30 minutes, it goes straight back to the Feed", (await path()) === "/feed", await path());
  check("...with the same post in the same place on screen", Math.abs((await topOf(third)) - 150) <= 4, `top ${await topOf(third)}`);
  check(
    "...without replaying the reveal",
    await kit.evaluate(`!document.querySelector("[data-state=sealed]") && ![...document.querySelectorAll("button")].some((button) => button.innerText.includes("Replay the reveal"))`),
  );
  await kit.shot("resumed-feed");

  // 3. Opened from "See the reveal" (?reveal=1): noted without it.
  await kit.goto("/feed?reveal=1", 5000);
  await kit.evaluate("window.scrollTo(0, 300)");
  await sleep(1000);
  check(
    "The note is just the page (never “?reveal=1”), so the reveal never replays",
    decodeURIComponent((await cookie())?.value ?? "") === "/feed" && (await place())?.path === "/feed",
  );

  // 4. Moving to Home within Radia: stays on Home, and reopening does too.
  await kit.goto("/feed", 4000);
  await kit.click('nav a[href="/"]');
  await kit.waitFor(`location.pathname === "/"`, 15000).catch(() => {});
  await sleep(1000);
  check("Tapping Home in Radia goes to Home (the note doesn't send you back)", (await path()) === "/", await path());
  check("...and clears the note", (await cookie()) === null);
  await kit.goto("/", 4000);
  check("So if you were last on Home, it opens on Home", (await path()) === "/", await path());

  // 5. After 30 minutes the cookie has gone by itself: Home, as normal.
  await kit.goto("/people", 4000);
  check("Other pages are noted too (People)", decodeURIComponent((await cookie())?.value ?? "") === "/people");
  await kit.send("Network.deleteCookies", { name: "radia-resume", url: BASE });
  await kit.goto("/", 4000);
  check("Once the 30 minutes are up (the note has gone), it opens on Home as usual", (await path()) === "/", await path());

  // 6. In a browser tab (not the Home Screen app): nothing is noted, so no jumping about.
  await kit.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  await kit.goto("/feed", 4000);
  await kit.evaluate("window.scrollTo(0, 600)");
  await sleep(1000);
  check("In a browser tab, nothing is noted (the tab keeps its own place)", (await cookie()) === null);
  await kit.goto("/", 4000);
  check("...and opening Home stays on Home", (await path()) === "/", await path());

  // (Opening the Feed scrolled down to a later post makes that post's cover
  // the page's main picture, which Next.js's development mode points out.
  // On-screen pictures load straight away regardless.)
  const problems = kit.takeProblems().filter((problem) => !/was detected as the Largest Contentful Paint/.test(problem));
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nAll resume checks passed." : `\n${failures} resume check(s) failed.`);
process.exitCode = failures ? 1 : 0;
