// Checks the 30-second previews: the play button on Feed posts and on Home,
// play and pause, one at a time, and stopping when you leave the page.
// Run against the local dev server (TEST database) only.
// Usage: node preview-flow.mjs <project dir> <out dir>
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sleep, spotifyPick, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
const { weeklyTimesAround } = await import(pathToFileURL(join(projectDir, "src/features/reveal/weekly-time.ts")).href);
const { REVEAL_SCHEDULE } = await import(pathToFileURL(join(projectDir, "src/config.ts")).href);
const { findPreviewUrl } = await import(pathToFileURL(join(projectDir, "src/features/pick/song-previews.ts")).href);

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

await withEdge({ projectDir, outDir }, async (kit) => {
  if (process.env.RADIA_BASE_URL) throw new Error("Run this against the local dev server (test database) only.");
  const { previous, next } = weeklyTimesAround(Date.now(), REVEAL_SCHEDULE);

  async function clickVisible(selector) {
    await kit
      .waitFor(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find((c) => c.checkVisibility()); return Boolean(e) && Object.keys(e).some((k) => k.startsWith("__reactProps")); })()`, 30000)
      .catch(() => {});
    const box = await kit.evaluate(`(() => {
      const element = [...document.querySelectorAll(${JSON.stringify(selector)})].find((c) => c.checkVisibility());
      if (!element) return null;
      element.scrollIntoView({ block: "center" });
      const r = element.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    if (!box) throw new Error(`Nothing to click: ${selector}`);
    for (const type of ["mousePressed", "mouseReleased"]) {
      await kit.send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
    }
  }
  // The audio next to a post's play button.
  const audioOf = (post) => `document.querySelector('article[aria-label="${post}"] audio')`;
  const isPlaying = (post) => `(() => { const a = ${audioOf(post)}; return Boolean(a) && !a.paused && a.currentTime > 0.5; })()`;

  // Two friends with revealed picks that have previews, and one without.
  const robin = await kit.createExtraPerson("Robin Test");
  const sam = await kit.createExtraPerson("Sam Test");
  const alex = await kit.createExtraPerson("Alex Test");
  for (const [person, query, withPreview] of [
    [robin, "Mr Brightside The Killers", true],
    [sam, "Dancing Queen ABBA", true],
    [alex, "Wonderwall Oasis", false],
  ]) {
    const song = await spotifyPick(query);
    const previewUrl = withPreview ? await findPreviewUrl({ trackName: song.track_name, artistName: song.artist_name }) : null;
    if (withPreview && !previewUrl) throw new Error(`No preview found for ${query}`);
    const { error } = await kit.admin
      .from("picks")
      .insert({ ...song, preview_url: previewUrl, user_id: person.id, reveal_at: new Date(previous).toISOString() });
    if (error) throw new Error(`Couldn't add a pick: ${error.message}`);
  }
  // Your own pick for the next reveal, with a preview, for Home.
  const mine = await spotifyPick("Bohemian Rhapsody Queen");
  const minePreview = await findPreviewUrl({ trackName: mine.track_name, artistName: mine.artist_name });
  await kit.admin
    .from("picks")
    .insert({ ...mine, preview_url: minePreview, user_id: kit.userId, reveal_at: new Date(next).toISOString() });

  // 1. The Feed: play buttons only where there's a preview.
  await kit.goto("/feed", 6000);
  const robinPost = "Robin Test’s pick";
  const samPost = "Sam Test’s pick";
  const buttons = await kit.evaluate(`[...document.querySelectorAll("main article")].map((a) => ({
    post: a.getAttribute("aria-label"),
    button: a.querySelector('button[aria-label^="Play a 30-second preview"]')?.getAttribute("aria-label") ?? null,
  }))`);
  check(
    "Posts with a preview have a play button",
    buttons.filter((b) => b.button).map((b) => b.post).sort().join() === [robinPost, samPost].sort().join(),
    JSON.stringify(buttons),
  );
  check(
    "The button says what it plays",
    buttons.find((b) => b.post === robinPost)?.button === "Play a 30-second preview of Mr. Brightside by The Killers",
    buttons.find((b) => b.post === robinPost)?.button,
  );
  check("Nothing downloads until you tap", await kit.evaluate(`[...document.querySelectorAll("main audio")].every((a) => a.preload === "none" && a.readyState === 0)`));

  // 2. Tap to play.
  await clickVisible(`article[aria-label="${robinPost}"] button[aria-label^="Play"]`);
  const started = await kit.waitFor(isPlaying(robinPost), 20000).then(() => true, () => false);
  check("Tapping plays the preview", started);
  check(
    "...and the button becomes Pause",
    await kit.evaluate(`Boolean(document.querySelector('article[aria-label="${robinPost}"] button[aria-label^="Pause the preview"]'))`),
  );
  await sleep(1500);
  await kit.shot("preview-playing");

  // 3. Starting another stops the first.
  await clickVisible(`article[aria-label="${samPost}"] button[aria-label^="Play"]`);
  const switched = await kit.waitFor(isPlaying(samPost), 20000).then(() => true, () => false);
  check(
    "Starting another preview stops the first",
    switched && (await kit.evaluate(`${audioOf(robinPost)}.paused`)),
  );

  // 4. Tap again to pause.
  await clickVisible(`article[aria-label="${samPost}"] button[aria-label^="Pause"]`);
  await kit.waitFor(`${audioOf(samPost)}.paused`, 5000).catch(() => {});
  check("Tapping again pauses it", await kit.evaluate(`${audioOf(samPost)}.paused`));

  // 5. Leaving the page stops it.
  await clickVisible(`article[aria-label="${samPost}"] button[aria-label^="Play"]`);
  await kit.waitFor(isPlaying(samPost), 20000).catch(() => {});
  await clickVisible('nav a[href="/people"]');
  await kit.waitFor(`location.pathname === "/people"`, 15000).catch(() => {});
  await sleep(1000);
  check("Going to another page stops the preview", await kit.evaluate(`[...document.querySelectorAll("audio")].every((a) => a.paused)`));

  // 6. Home: your own pick has a preview button too.
  await kit.goto("/", 6000);
  check(
    "Your pick on Home has a play button",
    await kit.evaluate(`Boolean([...document.querySelectorAll('main button[aria-label^="Play a 30-second preview"]')].find((b) => b.checkVisibility()))`),
  );
  await clickVisible('main button[aria-label^="Play a 30-second preview"]');
  const homePlays = await kit
    .waitFor(`[...document.querySelectorAll("main audio")].some((a) => !a.paused && a.currentTime > 0.5)`, 20000)
    .then(() => true, () => false);
  check("...and it plays", homePlays);
  await kit.shot("preview-home");

  const problems = kit.takeProblems();
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nAll preview checks passed." : `\n${failures} preview check(s) failed.`);
process.exitCode = failures ? 1 : 0;
