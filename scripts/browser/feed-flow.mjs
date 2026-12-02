// Checks the Feed: the empty state, then a full feed from the latest reveal.
// Usage: node feed-flow.mjs <project dir> <out dir>
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sleep, spotifyPick, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
const { weeklyTimesAround } = await import(pathToFileURL(join(projectDir, "src/features/reveal/weekly-time.ts")).href);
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
  // Sam is also in a group with you (a coloured tag on Sam's post). People
  // comment: three on Sam's post (the Feed shows the newest two), one on
  // Alex's, none on yours.
  const { data: picks } = await kit.admin
    .from("picks")
    .select("id, user_id")
    .eq("reveal_at", new Date(previous).toISOString())
    .in("user_id", [sam.id, alex.id, kit.userId]);
  const pickOf = (id) => picks.find((pick) => pick.user_id === id).id;
  const { data: groupId, error: groupError } = await sam.client.rpc("create_group", { p_name: "Uni Crew" });
  if (groupError) throw new Error(`Couldn't add a group: ${groupError.message}`);
  await kit.admin.from("group_members").insert({ group_id: groupId, user_id: kit.userId });
  // Sam and Alex are friends too, so they can comment on each other's posts.
  await kit.admin.from("friendships").insert([
    { user_id: sam.id, friend_id: alex.id },
    { user_id: alex.id, friend_id: sam.id },
  ]);
  const longComment = "This takes me straight back to long drives with my dad, windows down, singing every word completely out of tune. Absolute classic, never gets old.";
  for (const [person, pick, body] of [
    [alex, pickOf(sam.id), "First!"],
    [alex, pickOf(sam.id), longComment],
    [sam, pickOf(sam.id), "Ha, love that"],
    [sam, pickOf(alex.id), "Such a good one"],
  ]) {
    const { error } = await person.client.from("comments").insert({ pick_id: pick, user_id: person.id, body });
    if (error) throw new Error(`Couldn't add a comment: ${error.message}`);
    await sleep(50); // keep their order distinct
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
  const captions = await kit.evaluate(`[...document.querySelectorAll("article")].map((a) => a.querySelector("[data-caption]")?.innerText ?? null)`);
  check(
    "Captions read like Instagram: the name in bold, then the caption, with no quotation marks",
    captions[0] === "Sam Test Sunday morning, coffee, this. Perfect." &&
      captions[1] === null &&
      (await kit.evaluate(`getComputedStyle(document.querySelector("[data-caption] span")).fontWeight`)) >= 600 &&
      !captions.join("").match(/[“”"]/),
    JSON.stringify(captions),
  );
  const links = await kit.evaluate(`[...document.querySelectorAll('article a[href^="https://open.spotify.com/"]')].map((a) => a.href + "|" + a.target)`);
  check("Each post has an Open in Spotify link to the right song", links.length === 3 && links.every((link, i) => link === `${revealed[i].spotify_url}|_blank`), links.join(" "));
  check(
    "...as a small pill with Spotify's logo, in the row under the cover",
    await kit.evaluate(`[...document.querySelectorAll('[data-action="spotify"]')].every((a) => a.innerText.trim().startsWith("Open in Spotify") && a.querySelector("svg") && a.getBoundingClientRect().height <= 36)`),
  );
  check("Each post has a comments button", await kit.evaluate(`[...document.querySelectorAll("article")].every((a) => a.querySelector('button[data-action="comments"]'))`));
  check("Group tags still show (Sam is in Uni Crew with you)", await kit.evaluate(`[...document.querySelectorAll("article")][0].querySelector('[data-group-tag="Uni Crew"]') !== null`));
  const previews = await kit.evaluate(`[...document.querySelectorAll("[data-comments-preview]")].map((preview) => [...preview.children].map((line) => line.innerText))`);
  check(
    "Sam's post shows the newest two comments, oldest first, then “View all 3 comments”",
    previews[0]?.length === 3 && previews[0][0].startsWith("Alex Test This takes me straight back") && previews[0][1] === "Sam Test Ha, love that" && previews[0][2] === "View all 3 comments",
    JSON.stringify(previews[0]),
  );
  check("A post with one comment shows it, without “View all”", JSON.stringify(previews[1]) === JSON.stringify(["Sam Test Such a good one"]), JSON.stringify(previews[1]));
  check("A post with no comments shows a quiet “Add a comment…”", JSON.stringify(previews[2]) === JSON.stringify(["Add a comment…"]), JSON.stringify(previews[2]));
  check(
    "A long comment is cut off after two lines",
    await kit.evaluate(`(() => { const line = document.querySelector("[data-comments-preview] > span"); const height = parseFloat(getComputedStyle(line).lineHeight); return line.scrollHeight > line.clientHeight && line.clientHeight <= height * 2 + 1; })()`),
  );
  const sizes = await kit.evaluate(`(() => { const [first, second] = document.querySelectorAll("main article"); const cover = first.querySelector("img[alt^='Album cover']"); return { post: first.getBoundingClientRect().height, gap: second.getBoundingClientRect().top - first.getBoundingClientRect().bottom, cover: cover.getBoundingClientRect().width, card: first.getBoundingClientRect().width }; })()`);
  // An iPhone shows about 595px of the Feed in Safari (between the browser's
  // bars and Radia's bottom bar), so a post of up to ~535px lets the next one peek in.
  check("The cover is smaller than the card, so the next post peeks in on an iPhone", sizes.cover < sizes.card * 0.75 && sizes.post + sizes.gap <= 555, JSON.stringify(sizes));
  check("Covers load", await kit.waitFor(`[...document.querySelectorAll("article img")].every((img) => img.complete && img.naturalWidth > 0)`, 15000).catch(() => false));
  check("Picks for the upcoming reveal stay hidden", !feedText.includes("Never Gonna Give You Up") && !feedText.includes("SECRET"));
  check("The end of the Feed points to the next reveal", feedText.includes("You’re all caught up"));
  check("The music note in the bottom bar is highlighted", await kit.evaluate(`document.querySelector('nav a[aria-current="page"]')?.getAttribute("href") === "/feed"`));
  await kit.shot("feed-top");
  await kit.shotFull("feed-full");

  // Tapping the music note while already on the Feed scrolls back to the top.
  await kit.evaluate("window.scrollTo(0, document.body.scrollHeight)");
  await sleep(300);
  const scrolledDown = await kit.evaluate("Math.round(scrollY)");
  await kit.click('nav a[href="/feed"]');
  await sleep(1500);
  check(
    "Tapping the Feed icon on the Feed scrolls back to the top",
    scrolledDown > 200 && (await kit.evaluate("Math.round(scrollY)")) === 0 && (await kit.evaluate("location.pathname")) === "/feed",
    `${scrolledDown} → ${await kit.evaluate("Math.round(scrollY)")}`,
  );

  const problems = kit.takeProblems();
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nAll Feed checks passed." : `\n${failures} Feed check(s) failed.`);
process.exitCode = failures ? 1 : 0;
