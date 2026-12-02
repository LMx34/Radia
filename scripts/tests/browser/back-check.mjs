// Checks "← Back" on profiles: back to People, the Feed or a group (wherever
// you came from), and to People when a profile was opened from a link.
// Usage: node back-check.mjs <project dir> <out dir>
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { spotifyPick, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
const { weeklyTimesAround } = await import(pathToFileURL(join(projectDir, "src/features/reveal/weekly-time.ts")).href);
const { REVEAL_SCHEDULE } = await import(pathToFileURL(join(projectDir, "src/config.ts")).href);

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

await withEdge({ projectDir, outDir }, async (kit) => {
  if (process.env.RADIA_BASE_URL && !process.env.ALLOW_LIVE) throw new Error("Run this against the local dev server (test database) only.");
  const path = () => kit.evaluate("location.pathname");

  // Clicks the visible element matching the selector whose text includes
  // `text`, once React has made it interactive.
  async function clickVisible(selector, text) {
    const find = `[...document.querySelectorAll(${JSON.stringify(selector)})].find(
      (candidate) => candidate.checkVisibility() && candidate.textContent.trim().includes(${JSON.stringify(text)}),
    )`;
    await kit
      .waitFor(`(() => { const e = ${find}; return Boolean(e) && Object.keys(e).some((key) => key.startsWith("__reactProps")); })()`, 30000)
      .catch(() => {});
    const box = await kit.evaluate(`(() => {
      const element = ${find};
      if (!element) return null;
      element.scrollIntoView({ block: "center" });
      const r = element.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    if (!box) throw new Error(`Nothing to click: ${selector} "${text}"`);
    for (const type of ["mousePressed", "mouseReleased"]) {
      await kit.send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
    }
  }
  async function goBackTo(expected, label = "← Back") {
    await clickVisible("main a", label);
    await kit.waitFor(`location.pathname === ${JSON.stringify(expected)}`, 15000).catch(() => {});
    return (await path()) === expected;
  }

  // Robin: a friend with a song on the Feed, in a group with you.
  const robin = await kit.createExtraPerson("Robin Test");
  const { previous } = weeklyTimesAround(Date.now(), REVEAL_SCHEDULE);
  await kit.admin
    .from("picks")
    .insert({ ...(await spotifyPick("Dancing Queen ABBA")), user_id: robin.id, reveal_at: new Date(previous).toISOString() });
  const { data: groupId } = await robin.client.rpc("create_group", { p_name: "Back Test" });
  await kit.admin.from("group_members").insert({ group_id: groupId, user_id: kit.userId });

  // 1. People → Robin → Back.
  await kit.goto("/people", 6000);
  await clickVisible(`main a[href="/people/${robin.id}"]`, "Robin Test");
  await kit.waitFor(`location.pathname === "/people/${robin.id}"`, 15000).catch(() => {});
  check(
    "A friend's profile has ← Back at the top",
    await kit.evaluate(`[...document.querySelectorAll("main a")].some((a) => a.checkVisibility() && a.textContent.trim() === "← Back")`),
  );
  await kit.waitFor(`!!document.querySelector("main [data-confirm-trigger]")`, 10000).catch(() => {});
  await kit.shot("profile-back");
  check("From People, Back returns to People", await goBackTo("/people"));

  // 2. Feed → a friend → Back: back on the Feed, in the same place. (Two
  //    more friends' songs, after Robin's, make the Feed long enough to scroll.)
  let alex = null;
  for (const [name, query] of [["Sam Test", "Dreams Fleetwood Mac"], ["Alex Test", "Golden Hour JVKE"]]) {
    const person = await kit.createExtraPerson(name);
    alex = person;
    await kit.admin
      .from("picks")
      .insert({ ...(await spotifyPick(query)), user_id: person.id, reveal_at: new Date(previous).toISOString() });
  }
  await kit.goto("/feed", 6000);
  await kit.evaluate(`document.querySelector('article a[href="/people/${alex.id}"]').scrollIntoView({ block: "center" })`);
  await new Promise((resolve) => setTimeout(resolve, 500));
  const feedScroll = await kit.evaluate("Math.round(scrollY)");
  await clickVisible(`article a[href="/people/${alex.id}"]`, "Alex Test");
  await kit.waitFor(`location.pathname === "/people/${alex.id}"`, 15000).catch(() => {});
  check("From the Feed, Back returns to the Feed", await goBackTo("/feed"));
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const backScroll = await kit.evaluate("Math.round(scrollY)");
  check("...in the same place on it", feedScroll > 100 && Math.abs(backScroll - feedScroll) <= 4, `${feedScroll} → ${backScroll}`);

  // 3. Group → Robin → Back.
  await kit.goto(`/groups/${groupId}`, 6000);
  await clickVisible(`main a[href="/people/${robin.id}"]`, "Robin Test");
  await kit.waitFor(`location.pathname === "/people/${robin.id}"`, 15000).catch(() => {});
  check("From a group, Back returns to the group", await goBackTo(`/groups/${groupId}`));

  // 4. Opened straight from a link: nowhere in Radia to go back to.
  await kit.goto(`/people/${robin.id}`, 6000);
  check("Opened from a link, it says “← People” and goes there", await goBackTo("/people", "← People"));

  // 5. Your own profile, from the corner.
  await kit.goto("/feed", 6000);
  await clickVisible('header a[aria-label="Your profile"]', "");
  await kit.waitFor(`location.pathname === "/people/${kit.userId}"`, 15000).catch(() => {});
  check("Your own profile's Back returns to where you were", await goBackTo("/feed"));

  const problems = kit.takeProblems();
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nAll back-link checks passed." : `\n${failures} back-link check(s) failed.`);
process.exitCode = failures ? 1 : 0;
