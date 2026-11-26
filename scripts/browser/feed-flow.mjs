// Checks the Feed: the empty state, then a full feed from the latest reveal.
// Usage: node feed-flow.mjs <project dir> <out dir>
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sleep, spotifyPick, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
const { weeklyTimesAround } = await import(pathToFileURL(join(projectDir, "src/lib/weekly-time.ts")).href);
const { REVEAL_SCHEDULE } = await import(pathToFileURL(join(projectDir, "src/config.ts")).href);

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

await withEdge({ projectDir, outDir }, async (kit) => {
  const text = () => kit.evaluate(`document.querySelector("main").innerText`);

  // 1. Before anything has been revealed: the friendly empty state.
  const { count: revealedBefore } = await kit.admin
    .from("picks")
    .select("id", { count: "exact", head: true })
    .lte("reveal_at", new Date().toISOString());
  await kit.goto("/feed");
  const emptyText = await text();
  if (revealedBefore === 0) {
    check("Before the first reveal, the Feed says so", emptyText.includes("Nothing to see… yet") && emptyText.includes("next reveal"), emptyText.slice(0, 120));
  } else {
    console.log(`(skipping the first-reveal check: ${revealedBefore} revealed pick(s) already exist)`);
  }
  check("The empty Feed links to the picker", await kit.evaluate(`!!document.querySelector('main a[href="/pick"]')`));
  await kit.shot("feed-empty");

  // 2. Three people picked for the latest reveal (added as the server, since
  //    the database won't let anyone backdate a pick), plus picks for the
  //    upcoming reveal that must stay hidden.
  const { previous, next } = weeklyTimesAround(Date.now(), REVEAL_SCHEDULE);
  const sam = await kit.createExtraPerson("Sam Test");
  const alex = await kit.createExtraPerson("Alex Test");
  const revealed = [
    { user_id: sam.id, ...(await spotifyPick("Dreams Fleetwood Mac")), caption: "Sunday morning, coffee, this. Perfect." },
    { user_id: alex.id, ...(await spotifyPick("Golden Hour JVKE")), caption: null },
    {
      user_id: kit.userId,
      ...(await spotifyPick("Bohemian Rhapsody Queen")),
      caption: "A very long caption to check that wrapping works nicely on a phone screen, because some people have a lot to say about their song choices!!",
    },
  ];
  for (const row of revealed) {
    const { error } = await kit.admin.from("picks").insert({ ...row, reveal_at: new Date(previous).toISOString() });
    if (error) throw new Error(`Couldn't add a revealed pick: ${error.message}`);
    await sleep(50); // keep their created_at order distinct
  }
  const upcoming = { ...(await spotifyPick("Never Gonna Give You Up")), caption: "SECRET until Sunday" };
  const { error: hiddenError } = await sam.client.from("picks").insert({ ...upcoming, reveal_at: new Date(next).toISOString() });
  if (hiddenError) throw new Error(`Couldn't add Sam's upcoming pick: ${hiddenError.message}`);

  // 3. The Feed shows the three revealed picks, in the order people picked.
  await kit.goto("/feed", 4000);
  const feedText = await text();
  check("The Feed has a heading and the reveal time", feedText.includes("This week’s picks") && feedText.includes("3 picks"));
  const authors = await kit.evaluate(`[...document.querySelectorAll("main article")].map((a) => a.getAttribute("aria-label").replace("’s pick", ""))`);
  check("Posts appear in the order people picked", JSON.stringify(authors) === JSON.stringify(["Sam Test", "Alex Test", "Test Viewer"]), JSON.stringify(authors));
  check(
    "Only your own post is tagged 'You'",
    JSON.stringify(
      await kit.evaluate(`[...document.querySelectorAll("article")].map((a) => [...a.querySelectorAll("header span")].some((s) => s.innerText === "You"))`),
    ) === JSON.stringify([false, false, true]),
  );
  check("Each post shows song, artist and cover", await kit.evaluate(`[...document.querySelectorAll("article")].every((a) => a.querySelector("h2")?.innerText && a.querySelector("img"))`));
  check("Captions show, and a post without one shows none", feedText.includes("Sunday morning, coffee, this. Perfect.") && (await kit.evaluate(`[...document.querySelectorAll("article")][1].innerText.includes("“")`)) === false);
  const links = await kit.evaluate(`[...document.querySelectorAll('article a[href^="https://open.spotify.com/"]')].map((a) => a.href + "|" + a.target)`);
  check("Each post has an Open in Spotify link to the right song", links.length === 3 && links.every((link, i) => link === `${revealed[i].spotify_url}|_blank`), links.join(" "));
  check("Covers load", await kit.waitFor(`[...document.querySelectorAll("article img")].every((img) => img.complete && img.naturalWidth > 0)`, 15000).catch(() => false));
  check("Picks for the upcoming reveal stay hidden", !feedText.includes("Never Gonna Give You Up") && !feedText.includes("SECRET"));
  check("The end of the Feed points to the next reveal", feedText.includes("You’re all caught up"));
  check("The music note in the bottom bar is highlighted", await kit.evaluate(`document.querySelector('nav a[aria-current="page"]')?.getAttribute("href") === "/feed"`));
  await kit.shot("feed-top");
  await kit.shotFull("feed-full");

  const problems = kit.takeProblems();
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nAll Feed checks passed." : `\n${failures} Feed check(s) failed.`);
process.exitCode = failures ? 1 : 0;
