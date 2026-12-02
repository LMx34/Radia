// Checks the album-colour tints on the Feed: posts whose cover has a lively
// main colour are tinted with a dark version of it (fading into the normal
// background), and posts with a grey cover or no colour keep the normal
// background. The colours are worked out the same way as the server does
// when a pick is saved. Saves a screenshot of the tinted Feed.
// Run against the local dev server (TEST database).
// Usage: node tints-flow.mjs <project dir> <out dir>
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sleep, spotifyPick, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
const { weeklyTimesAround } = await import(pathToFileURL(join(projectDir, "src/features/reveal/weekly-time.ts")).href);
const { REVEAL_SCHEDULE } = await import(pathToFileURL(join(projectDir, "src/config.ts")).href);
const { mainColour, postTint } = await import(pathToFileURL(join(projectDir, "src/features/pick/album-colour.ts")).href);
const sharp = createRequire(join(projectDir, "package.json"))("sharp");

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

// The same steps as the server (src/features/pick/album-art.ts).
async function albumColour(url) {
  const response = await fetch(url);
  const { data, info } = await sharp(Buffer.from(await response.arrayBuffer()))
    .resize(32, 32, { fit: "cover" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return mainColour(data, info.channels);
}

await withEdge({ projectDir, outDir }, async (kit) => {
  if (process.env.RADIA_BASE_URL) throw new Error("Run this against the local dev server (test database) only.");
  const { previous } = weeklyTimesAround(Date.now(), REVEAL_SCHEDULE);

  const sam = await kit.createExtraPerson("Sam Test");
  const alex = await kit.createExtraPerson("Alex Test");
  const jo = await kit.createExtraPerson("Jo Test");
  const picks = {};
  // Sam, Alex and you get your cover's real colour; Jo's is forced to grey.
  for (const [label, personId, query, forced] of [
    ["sam", sam.id, "Blinding Lights The Weeknd"],
    ["alex", alex.id, "Golden Hour JVKE"],
    ["you", kit.userId, "Watermelon Sugar Harry Styles"],
    ["jo", jo.id, "Dreams Fleetwood Mac", "#808080"],
  ]) {
    const song = await spotifyPick(query);
    const colour = forced ?? (await albumColour(song.album_art_url));
    const { data, error } = await kit.admin
      .from("picks")
      .insert({ user_id: personId, reveal_at: new Date(previous).toISOString(), ...song, album_colour: colour })
      .select("id")
      .single();
    if (error) throw new Error(`Couldn't add a pick: ${error.message}`);
    picks[label] = { id: data.id, colour };
    await sleep(50);
  }
  // And a pick from before colours existed: no colour at all.
  const casey = await kit.createExtraPerson("Casey Test");
  {
    const { data, error } = await kit.admin
      .from("picks")
      .insert({ user_id: casey.id, reveal_at: new Date(previous).toISOString(), ...(await spotifyPick("Bohemian Rhapsody Queen")) })
      .select("id")
      .single();
    if (error) throw new Error(`Couldn't add a pick: ${error.message}`);
    picks.casey = { id: data.id, colour: null };
  }

  await kit.goto("/feed");
  await kit.waitFor(`document.querySelectorAll("article[data-post]").length === 5`, 30000);
  await sleep(1500);
  const tintOf = (pick) => kit.evaluate(`document.querySelector('article[data-post="${pick}"]').dataset.tint ?? null`);
  const backgroundOf = (pick) =>
    kit.evaluate(`getComputedStyle(document.querySelector('article[data-post="${pick}"]')).backgroundImage`);

  for (const label of ["sam", "alex", "you"]) {
    const { id, colour } = picks[label];
    const expected = postTint(colour);
    const shown = await tintOf(id);
    check(
      `${label === "you" ? "Your" : `${label[0].toUpperCase()}${label.slice(1)}'s`} post is tinted from its cover (${colour})`,
      Boolean(expected) && shown === expected && (await backgroundOf(id)).includes("linear-gradient"),
      `expected ${expected}, shown ${shown}`,
    );
  }
  check("A grey cover keeps the normal background", (await tintOf(picks.jo.id)) === null && (await backgroundOf(picks.jo.id)) === "none");
  check("A pick with no colour keeps the normal background", (await tintOf(picks.casey.id)) === null && (await backgroundOf(picks.casey.id)) === "none");

  // Two tinted posts on screen together, for Lewis.
  await kit.evaluate(`document.querySelector('article[data-post="${picks.sam.id}"]').scrollIntoView({ block: "start" }); window.scrollBy(0, -12)`);
  await sleep(800);
  await kit.shot("1-feed-tints");
  await kit.shotFull("2-feed-tints-full");

  // A post's own page is tinted the same way.
  await kit.goto(`/posts/${picks.alex.id}`);
  await kit.waitFor(`!!document.querySelector('article[data-post="${picks.alex.id}"]')`, 30000);
  check("A post's own page has the same tint", (await tintOf(picks.alex.id)) === postTint(picks.alex.colour));

  const problems = kit.takeProblems();
  check("No errors on the page", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nAll album-colour tint checks passed." : `\n${failures} album-colour tint check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
