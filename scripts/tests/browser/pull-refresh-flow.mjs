// Checks pull to refresh on a pretend touch screen: pulling down from the
// top of the Feed brings in new comments and likes without reloading the
// app (with the stereo dial spinning meanwhile), and the same on People (a
// new friend request) and a profile (a new name). A short pull, a pull that
// starts partway down the page, and a pull while a slide-up sheet is open
// all do nothing.
// Run against the local dev server (TEST database).
// Usage: node pull-refresh-flow.mjs <project dir> <out dir>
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
  if (process.env.RADIA_BASE_URL) throw new Error("Run this against the local dev server (test database) only.");
  const { previous } = weeklyTimesAround(Date.now(), REVEAL_SCHEDULE);

  // Sam and Alex are your friends; Robin isn't (yet).
  const sam = await kit.createExtraPerson("Sam Test");
  const alex = await kit.createExtraPerson("Alex Test");
  const robin = await kit.createExtraPerson("Robin Test", { friend: false });
  const picks = {};
  for (const [personId, query] of [
    [sam.id, "Dreams Fleetwood Mac"],
    [alex.id, "Golden Hour JVKE"],
    [kit.userId, "Bohemian Rhapsody Queen"],
  ]) {
    const { data, error } = await kit.admin
      .from("picks")
      .insert({ user_id: personId, reveal_at: new Date(previous).toISOString(), ...(await spotifyPick(query)) })
      .select("id")
      .single();
    if (error) throw new Error(`Couldn't add a pick: ${error.message}`);
    picks[personId] = data.id;
    await sleep(50);
  }
  const comment = async (person, pick, body) => {
    const { error } = await person.client.from("comments").insert({ pick_id: pick, user_id: person.id, body });
    if (error) throw new Error(`Couldn't add a comment: ${error.message}`);
  };

  // A phone-sized touch screen.
  await kit.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await kit.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });

  const state = () => kit.evaluate(`document.querySelector("[data-pull-refresh]")?.dataset.pullRefresh ?? null`);
  const pageText = () => kit.evaluate("document.body.innerText");
  // Every state the dial passes through, recorded by the page itself.
  const recordStates = () =>
    kit.evaluate(`(() => {
      window.__pullStates = [];
      const dial = document.querySelector("[data-pull-refresh]");
      new MutationObserver(() => window.__pullStates.push(dial.dataset.pullRefresh)).observe(dial, { attributes: true });
      return true;
    })()`);
  const seenStates = () => kit.evaluate("window.__pullStates ?? []");
  // A finger going down at (x, y), moving `dy` px in steps, then lifting.
  async function drag(x, y, dy, { shotWhilePulling } = {}) {
    await kit.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    const steps = 12;
    for (let step = 1; step <= steps; step += 1) {
      await kit.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + (dy * step) / steps }] });
      await sleep(16);
    }
    if (shotWhilePulling) {
      await sleep(150);
      await kit.shot(shotWhilePulling);
    }
    await kit.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  const waitUntil = async (test, timeoutMs = 15000) => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (await test()) return true;
      await sleep(200);
    }
    return false;
  };

  console.log("The Feed");
  await kit.goto("/feed");
  await kit.waitFor(`document.querySelectorAll("article[data-post]").length === 3`, 30000);
  check("The dial is tucked away out of sight", (await state()) === "idle");
  await kit.evaluate("window.__sameApp = true");

  // While you're looking: Sam comments on their own post, and likes yours.
  await comment(sam, picks[sam.id], "Fresh from the pull");
  await sam.client.from("likes").insert({ pick_id: picks[kit.userId], user_id: sam.id });
  await sleep(500);
  check("The new comment isn't there before pulling", !(await pageText()).includes("Fresh from the pull"));

  await recordStates();
  await drag(195, 260, 220, { shotWhilePulling: "1-feed-pulling" });
  const refreshed = await waitUntil(async () => (await pageText()).includes("Fresh from the pull"));
  await kit.shot("2-feed-refreshing");
  check("Pulling down from the top brings in the new comment", refreshed);
  check(
    "...and the new like",
    await waitUntil(async () =>
      (await kit.evaluate(`document.querySelector('article[data-post="${picks[kit.userId]}"] [data-liked-by]')?.innerText ?? ""`)).includes("Sam Test"),
    ),
  );
  const seen = await seenStates();
  check(
    "The dial turned, was ready, then spun while refreshing",
    ["pulling", "ready", "refreshing"].every((step) => seen.includes(step)),
    seen.join(" → "),
  );
  check("The app didn't reload (it fetched the data only)", await kit.evaluate("window.__sameApp === true"));
  check("The dial goes away afterwards", await waitUntil(async () => (await state()) === "idle", 8000));

  console.log("\nWhen it shouldn't refresh");
  await comment(sam, picks[sam.id], "Second comment, not yet");
  await recordStates();
  await drag(195, 260, 90); // only 45px after resistance
  await sleep(2500);
  check("A short pull doesn't refresh", !(await pageText()).includes("Second comment, not yet") && !(await seenStates()).includes("refreshing"));

  // Partway down the page, pulling down just scrolls back up.
  await kit.evaluate("window.scrollTo(0, 500)");
  await sleep(300);
  await recordStates();
  await drag(195, 200, 400);
  await sleep(2500);
  const states = await seenStates();
  check("Scrolling back up from further down doesn't refresh", !states.includes("refreshing") && !states.includes("pulling"), states.join(" → ") || "no states");
  check("...it scrolls the page instead", (await kit.evaluate("window.scrollY")) < 500);

  // With the comments sheet open over the Feed.
  await kit.evaluate("window.scrollTo(0, 0)");
  await sleep(300);
  await kit.click(`article[data-post="${picks[alex.id]}"] [data-action="comments"]`);
  await kit.waitFor(`!!document.querySelector("dialog[open][data-sheet]")`, 10000);
  await sleep(600);
  await kit.evaluate("window.scrollTo(0, 0)");
  await recordStates();
  await drag(195, 120, 300);
  await sleep(2500);
  check(
    "With a slide-up sheet open, pulling doesn't refresh",
    !(await seenStates()).includes("refreshing") && !(await pageText()).includes("Second comment, not yet"),
    (await seenStates()).join(" → ") || "no states",
  );
  await kit.click("dialog[open] [data-sheet-close]");
  await kit.waitFor(`!document.querySelector("dialog[open]")`, 10000);
  await sleep(400);

  // Back at the top with the sheet closed, a pull works again.
  await kit.evaluate("window.scrollTo(0, 0)");
  await sleep(300);
  await drag(195, 260, 220);
  check("Once it's closed, pulling works again", await waitUntil(async () => (await pageText()).includes("Second comment, not yet")));
  check("...still without reloading", await kit.evaluate("window.__sameApp === true"));

  console.log("\nPeople");
  await kit.goto("/people");
  await kit.waitFor(`document.body.innerText.includes("Your code")`, 30000);
  await kit.evaluate("window.__sameApp = true");
  const { error: requestError } = await kit.admin.from("friend_requests").insert({ from_id: robin.id, to_id: kit.userId });
  if (requestError) throw new Error(`Couldn't add a friend request: ${requestError.message}`);
  await sleep(500);
  check("Robin's request isn't there before pulling", !(await pageText()).includes("Robin Test"));
  await drag(195, 260, 220);
  check("Pulling brings in a new friend request", await waitUntil(async () => (await pageText()).includes("Robin Test")));
  await sleep(800);
  await kit.shot("3-people-refreshed");
  check("...without reloading", await kit.evaluate("window.__sameApp === true"));

  console.log("\nA profile");
  await kit.goto(`/people/${sam.id}`);
  await kit.waitFor(`document.querySelector("h1")?.innerText.includes("Sam Test")`, 30000);
  await kit.evaluate("window.__sameApp = true");
  await kit.admin.from("profiles").update({ display_name: "Sam Renamed" }).eq("id", sam.id);
  await drag(195, 260, 220);
  check(
    "Pulling brings in their new name",
    await waitUntil(async () => (await kit.evaluate(`document.querySelector("h1")?.innerText ?? ""`)).includes("Sam Renamed")),
  );
  check("...without reloading", await kit.evaluate("window.__sameApp === true"));

  await kit.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  const problems = kit.takeProblems();
  check("No errors on the page", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nAll pull-to-refresh checks passed." : `\n${failures} pull-to-refresh check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
