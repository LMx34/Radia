// Checks streaks: the small pink flame with the number of revealed weeks in
// a row someone has picked, next to their name on Feed posts and on their
// profile. Only from 2 weeks up, never counting a pick for the upcoming
// reveal, and never for strangers. Saves screenshots of both.
// Run against the local dev server (TEST database).
// Usage: node streaks-flow.mjs <project dir> <out dir>
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sleep, spotifyPick, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
const { weeklyTimesAround } = await import(pathToFileURL(join(projectDir, "src/features/reveal/weekly-time.ts")).href);
const { REVEAL_SCHEDULE } = await import(pathToFileURL(join(projectDir, "src/config.ts")).href);
const WEEK = 7 * 24 * 60 * 60 * 1000;

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

await withEdge({ projectDir, outDir }, async (kit) => {
  if (process.env.RADIA_BASE_URL) throw new Error("Run this against the local dev server (test database) only.");
  const { previous, next } = weeklyTimesAround(Date.now(), REVEAL_SCHEDULE);

  const sam = await kit.createExtraPerson("Sam Test"); // 3 weeks in a row, and already picked for the next reveal
  const jo = await kit.createExtraPerson("Jo Test"); // 2 weeks in a row
  const alex = await kit.createExtraPerson("Alex Test"); // this week, after a gap: 1 (no flame)
  const robin = await kit.createExtraPerson("Robin Test", { friend: false }); // a stranger with a long streak
  const songs = [
    await spotifyPick("Blinding Lights The Weeknd"),
    await spotifyPick("Golden Hour JVKE"),
    await spotifyPick("Dreams Fleetwood Mac"),
  ];
  const rows = [];
  const add = (personId, weeksAgo, song = 0) =>
    rows.push({ user_id: personId, reveal_at: new Date(previous - weeksAgo * WEEK).toISOString(), ...songs[song % songs.length] });
  for (const weeksAgo of [0, 1, 2]) add(sam.id, weeksAgo, 0);
  for (const weeksAgo of [0, 1]) add(jo.id, weeksAgo, 1);
  for (const weeksAgo of [0, 2, 3]) add(alex.id, weeksAgo, 2);
  for (const weeksAgo of [0, 1, 2, 3, 4, 5]) add(robin.id, weeksAgo, 0);
  for (const weeksAgo of [0, 1, 2, 3]) add(kit.userId, weeksAgo, 1);
  // Picks for the upcoming reveal: they mustn't count.
  rows.push({ user_id: sam.id, reveal_at: new Date(next).toISOString(), ...songs[2] });
  rows.push({ user_id: kit.userId, reveal_at: new Date(next).toISOString(), ...songs[0] });
  for (const row of rows) {
    const { error } = await kit.admin.from("picks").insert(row);
    if (error) throw new Error(`Couldn't add a pick: ${error.message}`);
    await sleep(20);
  }
  const post = async (personId) => {
    const { data } = await kit.admin
      .from("picks")
      .select("id")
      .eq("user_id", personId)
      .eq("reveal_at", new Date(previous).toISOString())
      .single();
    return `article[data-post="${data.id}"]`;
  };
  const flameIn = (selector) => kit.evaluate(`document.querySelector('${selector} [data-streak]')?.dataset.streak ?? null`);

  console.log("The Feed");
  await kit.goto("/feed");
  await kit.waitFor(`document.querySelectorAll("article[data-post]").length === 4`, 30000);
  await sleep(1000);
  check("Sam's post has a flame with 3 (their pick for the next reveal doesn't count)", (await flameIn(await post(sam.id))) === "3", await flameIn(await post(sam.id)));
  check("Jo's post has a flame with 2", (await flameIn(await post(jo.id))) === "2");
  check("Alex (1 week, after a gap) has no flame", (await flameIn(await post(alex.id))) === null);
  check("Your own post shows your streak (4)", (await flameIn(await post(kit.userId))) === "4", await flameIn(await post(kit.userId)));
  check(
    "The flame says what it is to screen readers",
    (await kit.evaluate(`document.querySelector('${await post(sam.id)} [data-streak]').innerText`)).includes("3-week streak"),
  );
  await kit.evaluate(`document.querySelector('${await post(sam.id)}').scrollIntoView({ block: "start" }); window.scrollBy(0, -12)`);
  await sleep(600);
  await kit.shot("1-feed-streaks");

  console.log("\nProfiles");
  await kit.goto(`/people/${sam.id}`);
  await kit.waitFor(`document.querySelector("h1")?.innerText.includes("Sam Test")`, 30000);
  check("Sam's profile has the flame with 3, next to their name", (await flameIn("h1")) === "3");
  await kit.shot("2-profile-streak");
  await kit.goto(`/people/${alex.id}`);
  await kit.waitFor(`document.querySelector("h1")?.innerText.includes("Alex Test")`, 30000);
  check("Alex's profile has no flame", (await flameIn("h1")) === null);
  await kit.goto(`/people/${kit.userId}`);
  await kit.waitFor(`!!document.querySelector("h1")`, 30000);
  check("Your own profile shows your streak (4)", (await flameIn("h1")) === "4");
  await kit.goto(`/people/${robin.id}`);
  await sleep(1500);
  check(
    "A stranger's profile shows nothing (not even a streak)",
    !(await kit.evaluate(`document.body.innerText.includes("Robin Test")`)) && (await kit.evaluate(`document.querySelectorAll("[data-streak]").length`)) === 0,
  );

  const problems = kit.takeProblems().filter((problem) => !problem.includes("404"));
  check("No errors on the pages", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nAll streak checks passed." : `\n${failures} streak check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
