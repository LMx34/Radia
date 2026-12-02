// Checks People, profiles, single posts and Settings.
// Usage: node people-flow.mjs <project dir> <out dir>
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sleep, spotifyPick, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
const { weeklyTimesAround } = await import(pathToFileURL(join(projectDir, "src/features/reveal/weekly-time.ts")).href);
const { REVEAL_SCHEDULE } = await import(pathToFileURL(join(projectDir, "src/config.ts")).href);
const WEEK = 7 * 24 * 60 * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

await withEdge({ projectDir, outDir }, async (kit) => {
  const main = () => kit.evaluate(`document.querySelector("main").innerText`);
  const { previous, next } = weeklyTimesAround(Date.now(), REVEAL_SCHEDULE);

  // Robin: two revealed picks (last week and the week before) and one upcoming.
  const robin = await kit.createExtraPerson("Robin Test");
  const older = { ...(await spotifyPick("Wonderwall Oasis")), caption: "Two weeks ago" };
  const newer = { ...(await spotifyPick("Dancing Queen ABBA")), caption: "Last week" };
  await kit.admin.from("picks").insert({ ...older, user_id: robin.id, reveal_at: iso(previous - WEEK) }).select("id").single();
  const { data: newerRow } = await kit.admin.from("picks").insert({ ...newer, user_id: robin.id, reveal_at: iso(previous) }).select("id").single();
  const { data: hiddenRow, error: hiddenError } = await robin.client
    .from("picks")
    .insert({ ...(await spotifyPick("Never Gonna Give You Up")), caption: "SECRET", reveal_at: iso(next) })
    .select("id")
    .single();
  if (hiddenError) throw new Error(`Robin's upcoming pick failed: ${hiddenError.message}`);

  // People
  await kit.goto("/people");
  // (Pages you've left stay hidden in the background, so only read visible rows.)
  // (Friends and groups replaced the list of everyone: Robin is a friend here.)
  const friendLinks = await kit.evaluate(`[...document.querySelectorAll("main li a")]
    .filter((a) => a.checkVisibility())
    .map((a) => a.getAttribute("href"))`);
  check("People lists your friend Robin", friendLinks.includes(`/people/${robin.id}`), friendLinks.join(", "));
  check("You aren't in your own friends list", !friendLinks.includes(`/people/${kit.userId}`));
  check("The planet in the bottom bar is highlighted", await kit.evaluate(`document.querySelector('nav a[aria-current="page"]')?.getAttribute("href") === "/people"`));
  await kit.shot("people");

  // Robin's profile
  await kit.click(`main a[href="/people/${robin.id}"]`);
  await kit.waitFor(`location.pathname === "/people/${robin.id}" && !!document.querySelector("main h1")`, 15000);
  await sleep(1500);
  const profileText = await main();
  check("Robin's profile shows the name and 2 picks", profileText.includes("Robin Test") && profileText.includes("2 picks"));
  const tiles = await kit.evaluate(`[...document.querySelectorAll("main ul a")].filter((a) => a.checkVisibility()).map((a) => a.textContent.trim())`);
  check("The grid shows the revealed picks, newest first", tiles.length === 2 && tiles[0].startsWith(newer.track_name) && tiles[1].startsWith(older.track_name), JSON.stringify(tiles));
  check("The upcoming pick isn't on the profile", !profileText.includes("Never Gonna") && !tiles.some((tile) => tile.includes("Never Gonna")));
  check("No Settings or Log out on someone else's profile", !profileText.includes("Settings") && !profileText.includes("Log out"));
  await kit.waitFor(`[...document.querySelectorAll("main ul img")].every((img) => img.complete && img.naturalWidth > 0)`, 10000).catch(() => {});
  await kit.shot("profile-robin");

  // A single post, opened from the grid
  await kit.click("main ul li:first-child a");
  await kit.waitFor(`location.pathname === "/posts/${newerRow.id}" && !!document.querySelector("article")`, 15000);
  await sleep(1000);
  const postText = await main();
  check("Tapping a cover opens that post", postText.includes(newer.track_name) && postText.includes("Last week") && postText.includes("Revealed"));
  check(
    "The post has “← Back” (to Robin's profile), and Robin's name on it opens their profile",
    (await kit.evaluate(`document.querySelector("[data-back-link]")?.innerText.trim()`)) === "← Back" &&
      (await kit.evaluate(`!!document.querySelector('article header a[href="/people/${robin.id}"]')`)),
  );
  await kit.click("[data-back-link]");
  await kit.waitFor(`location.pathname === "/people/${robin.id}"`, 15000).catch(() => {});
  check("...and “← Back” returns to Robin's profile", (await kit.evaluate("location.pathname")) === `/people/${robin.id}`);
  await kit.click("main ul li:first-child a");
  await kit.waitFor(`location.pathname === "/posts/${newerRow.id}" && !!document.querySelector("article")`, 15000);
  await sleep(1000);
  await kit.shot("post");

  // Robin's upcoming pick can't be opened, even with its address
  await kit.goto(`/posts/${hiddenRow.id}`);
  check("An unrevealed pick can't be opened by someone else", (await kit.evaluate(`document.body.innerText`)).includes("We couldn’t find that page"));
  await kit.goto("/people/not-a-real-id");
  check("A broken profile address shows 'not found'", (await kit.evaluate(`document.body.innerText`)).includes("We couldn’t find that page"));
  await kit.goto(`/people/${randomUUID()}`);
  check("A profile that doesn't exist shows 'not found'", (await kit.evaluate(`document.body.innerText`)).includes("We couldn’t find that page"));

  // Your own profile, via your initial in the top-right corner
  await kit.goto("/");
  await kit.click('header a[aria-label="Your profile"]');
  await kit.waitFor(`location.pathname === "/people/${kit.userId}" && !!document.querySelector("main h1")`, 15000);
  await sleep(1000);
  const ownText = await main();
  check("Your initial opens your own profile", ownText.includes("Test Viewer") && ownText.includes("You"));
  check("Your profile has Settings and Log out", ownText.includes("Settings") && ownText.includes("Log out"));
  check("With no revealed picks, your profile says so", ownText.includes("Your picks will appear here after each reveal."));
  await kit.shot("profile-self");

  // Settings: a blank name is refused, a new name is saved and shows at once
  await kit.click('main a[href="/settings"]');
  await kit.waitFor(`location.pathname === "/settings" && !!document.querySelector("input[name=displayName]")`, 15000);
  await sleep(800);
  await kit.evaluate(`document.querySelector("input[name=displayName]").select()`);
  await kit.type("   ");
  await kit.click("form button[type=submit]");
  await kit.waitFor(`document.body.innerText.includes("Please enter your name.")`, 15000).catch(() => {});
  check("A blank name is refused", (await main()).includes("Please enter your name."));
  await kit.evaluate(`document.querySelector("input[name=displayName]").select()`);
  await kit.type("Renamed Viewer");
  await kit.click("form button[type=submit]");
  await kit.waitFor(`document.body.innerText.includes("Saved.")`, 15000).catch(() => {});
  await sleep(1000);
  check("Saving a new name says 'Saved.'", (await main()).includes("Saved."));
  check("The initial in the corner updates straight away", (await kit.evaluate(`document.querySelector('header a[aria-label="Your profile"]').innerText.trim()`)) === "R");
  const { data: renamed } = await kit.admin.from("profiles").select("display_name").eq("id", kit.userId).single();
  check("The new name is in the database", renamed?.display_name === "Renamed Viewer", renamed?.display_name);
  await kit.shot("settings-saved");

  // Names on the Feed lead to profiles
  await kit.goto("/feed");
  const firstAuthor = await kit.evaluate(`document.querySelector("article header a")?.getAttribute("href")`);
  if (firstAuthor) {
    await kit.click("article header a");
    await kit.waitFor(`location.pathname === ${JSON.stringify(firstAuthor)}`, 15000).catch(() => {});
    check("Tapping a name on the Feed opens their profile", (await kit.evaluate(`location.pathname`)) === firstAuthor, firstAuthor);
  } else {
    console.log("(no posts on the Feed to tap)");
  }

  const problems = kit.takeProblems();
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nAll People and profile checks passed." : `\n${failures} check(s) failed.`);
process.exitCode = failures ? 1 : 0;
