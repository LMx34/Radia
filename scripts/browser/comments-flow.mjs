// Checks comments: posting, reading, deleting (your own, and on your own
// pick), the Feed's comment links, and the "not revealed yet" state.
// Run against the local dev server (TEST database).
// Usage: node comments-flow.mjs <project dir> <out dir>
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sleep, spotifyPick, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
const { weeklyTimesAround } = await import(pathToFileURL(join(projectDir, "src/lib/weekly-time.ts")).href);
const { REVEAL_SCHEDULE } = await import(pathToFileURL(join(projectDir, "src/config.ts")).href);
const iso = (ms) => new Date(ms).toISOString();

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

await withEdge({ projectDir, outDir }, async (kit) => {
  if (process.env.RADIA_BASE_URL) throw new Error("Run this against the local dev server (test database) only.");
  const { previous, next } = weeklyTimesAround(Date.now(), REVEAL_SCHEDULE);
  const visibleComments = `[...document.querySelectorAll("#comments li")].filter((li) => li.checkVisibility()).map((li) => li.innerText.replace(/\\n+/g, " | "))`;

  // Robin and you both have picks from the latest reveal; you also have one for the next.
  const robin = await kit.createExtraPerson("Robin Test");
  const { data: robinPick } = await kit.admin
    .from("picks")
    .insert({ ...(await spotifyPick("Dancing Queen ABBA")), user_id: robin.id, reveal_at: iso(previous), caption: "Friday feeling" })
    .select("id")
    .single();
  const { data: yourPick } = await kit.admin
    .from("picks")
    .insert({ ...(await spotifyPick("Mr. Brightside")), user_id: kit.userId, reveal_at: iso(previous) })
    .select("id")
    .single();
  const { data: upcoming } = await kit.admin
    .from("picks")
    .insert({ ...(await spotifyPick("Wonderwall Oasis")), user_id: kit.userId, reveal_at: iso(next) })
    .select("id")
    .single();

  // The Feed invites comments.
  await kit.goto("/feed", 4000);
  const invites = await kit.evaluate(`[...document.querySelectorAll("article [data-comments-preview]")].map((a) => a.innerText.trim() + "|" + a.getAttribute("href"))`);
  check(
    "Each Feed post invites a comment (“Add a comment…”), linking to its comments",
    invites.length === 2 && invites.every((text) => text.startsWith("Add a comment…|/posts/") && text.endsWith("#comments")),
    JSON.stringify(invites),
  );

  // Open Robin's post from the Feed and comment.
  await kit.click(`article a[href="/posts/${robinPick.id}#comments"]`);
  await kit.waitFor(`location.pathname === "/posts/${robinPick.id}" && !!document.querySelector("#comment-body")`, 15000);
  await sleep(800);
  check("A post with no comments says so", (await kit.evaluate(`document.querySelector("#comments").innerText`)).includes("No comments yet"));
  await kit.evaluate(`document.querySelector("#comment-body").value = ""`);
  await kit.click("#comment-body");
  await kit.type("   ");
  await kit.click("#comments form button[type=submit]");
  await kit.waitFor(`document.querySelector("#comments").innerText.includes("Please write a comment first.")`, 15000).catch(() => {});
  check("A blank comment is refused", (await kit.evaluate(`document.querySelector("#comments").innerText`)).includes("Please write a comment first."));
  await kit.evaluate(`document.querySelector("#comment-body").select()`);
  await kit.type("What a tune!");
  await kit.click("#comments form button[type=submit]");
  await kit.waitFor(`${visibleComments}.length === 1`, 15000).catch(() => {});
  const afterPost = await kit.evaluate(visibleComments);
  check("Posting shows the comment with your name and 'just now'", afterPost.length === 1 && afterPost[0].includes("Test Viewer") && afterPost[0].includes("just now") && afterPost[0].includes("What a tune!"), JSON.stringify(afterPost));
  check("The comment box empties after posting", (await kit.evaluate(`document.querySelector("#comment-body").value`)) === "");

  // Robin replies; you see both, and can only delete your own.
  await robin.client.from("comments").insert({ pick_id: robinPick.id, body: "Thanks! Proper banger." });
  await kit.goto(`/posts/${robinPick.id}`);
  const both = await kit.evaluate(visibleComments);
  check("Comments show oldest first", both.length === 2 && both[0].includes("What a tune!") && both[1].includes("Proper banger"), JSON.stringify(both));
  const deletable = await kit.evaluate(`[...document.querySelectorAll("#comments li")].filter((li) => li.checkVisibility()).map((li) => !!li.querySelector('button[aria-label="Delete comment"]'))`);
  check("You can delete only your own comment on someone else's pick", JSON.stringify(deletable) === "[true,false]", JSON.stringify(deletable));
  await kit.shot("comments");

  await kit.click('#comments li button[aria-label="Delete comment"]');
  await kit.waitFor(`${visibleComments}.length === 1`, 15000).catch(() => {});
  check("Deleting asks first, then removes your comment", kit.dialogs.includes("Delete this comment?") && (await kit.evaluate(visibleComments)).length === 1);

  // The Feed shows the comment that's left, under the post.
  await kit.goto("/feed", 3000);
  const robinPreview = await kit.evaluate(`document.querySelector('article:has(a[href="/posts/${robinPick.id}#comments"]) [data-comments-preview]')?.innerText.trim()`);
  check("The Feed shows the latest comment under the post", robinPreview === "Robin Test Thanks! Proper banger.", robinPreview);

  // On your own pick, you can remove anyone's comment.
  await robin.client.from("comments").insert({ pick_id: yourPick.id, body: "Not this song again" });
  await kit.goto(`/posts/${yourPick.id}`);
  check("On your own pick, you can delete someone else's comment", await kit.evaluate(`!!document.querySelector('#comments li button[aria-label="Delete comment"]')`));
  await kit.click('#comments li button[aria-label="Delete comment"]');
  await kit.waitFor(`${visibleComments}.length === 0`, 15000).catch(() => {});
  const { count: left } = await kit.admin.from("comments").select("id", { count: "exact", head: true }).eq("pick_id", yourPick.id);
  check("...and it's gone from the database", left === 0, `${left} left`);

  // Your upcoming pick: no comments until the reveal.
  await kit.goto(`/posts/${upcoming.id}`);
  const upcomingText = await kit.evaluate(`document.querySelector("#comments").innerText`);
  check("Before the reveal, comments aren't open yet", upcomingText.includes("Comments open once it’s revealed.") && !(await kit.evaluate(`!!document.querySelector("#comment-body")`)));

  const problems = kit.takeProblems();
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nAll comment checks passed." : `\n${failures} comment check(s) failed.`);
process.exitCode = failures ? 1 : 0;
