// Checks the stereo's movement and the reveal: the needle, knobs, speaker
// pulse and "on air" light; "The picks are in!" on Home; the Feed's posts
// unveiling one at a time; and the same with reduced motion.
// Run against the local dev server (TEST database).
// Usage: node reveal-check.mjs <project dir> <out dir>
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
  const { previous, next } = weeklyTimesAround(Date.now(), REVEAL_SCHEDULE);
  const visible = (selector) =>
    `[...document.querySelectorAll(${JSON.stringify(selector)})].filter((e) => e.checkVisibility())`;

  async function clickVisible(selector, text = "") {
    const find = `${visible(selector)}.find((e) => e.textContent.includes(${JSON.stringify(text)}))`;
    await kit
      .waitFor(`(() => { const e = ${find}; return Boolean(e) && Object.keys(e).some((k) => k.startsWith("__reactProps")); })()`, 30000)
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
  // The moving layer's parts.
  const needleShift = () =>
    kit.evaluate(`parseFloat(([...document.querySelectorAll('svg line[stroke="#ff3347"]')].find((line) => !line.closest("[data-pull-refresh]"))?.style.transform ?? "").replace("translateX(", "")) || 0`);
  const leftKnobTurn = () =>
    kit.evaluate(`parseFloat((document.querySelectorAll('svg line[stroke="#2a1450"]')[0]?.style.transform ?? "").replace("rotate(", "")) || 0`);
  const onAirShown = () => kit.evaluate(`[...document.querySelectorAll("svg text")].some((t) => t.textContent === "ON AIR")`);
  const cardStates = () => kit.evaluate(`[...document.querySelectorAll("main [data-state]")].filter((e) => e.checkVisibility()).map((e) => e.dataset.state)`);

  // Two friends whose picks were revealed last Sunday.
  for (const [name, query] of [["Robin Test", "Mr Brightside The Killers"], ["Sam Test", "Dancing Queen ABBA"]]) {
    const person = await kit.createExtraPerson(name);
    const { error } = await kit.admin
      .from("picks")
      .insert({ ...(await spotifyPick(query)), user_id: person.id, reveal_at: new Date(previous).toISOString() });
    if (error) throw new Error(`Couldn't add a revealed pick: ${error.message}`);
  }

  // 1. Home: the stereo moves, and the picks are in.
  await kit.goto("/", 7000);
  const expectedShift = ((Date.now() - previous) / (next - previous)) * 156;
  const shift = await needleShift();
  check("The needle has travelled as far as the week has", Math.abs(shift - expectedShift) < 4, `${shift.toFixed(1)} vs ${expectedShift.toFixed(1)}`);
  const turnBefore = await leftKnobTurn();
  await sleep(2200);
  const turnAfter = await leftKnobTurn();
  check("The left knob ticks round with the seconds", turnBefore !== turnAfter, `${turnBefore}° → ${turnAfter}°`);
  check("The speaker pulses", await kit.evaluate(`Boolean(document.querySelector('ellipse[class*="animate-speaker-pulse"]'))`));
  check("The countdown digits slide in", await kit.evaluate(`document.querySelectorAll('[class*="animate-digit-in"]').length === 4`));
  check("No song picked yet, so no 'on air' light", !(await onAirShown()));
  const banner = await kit.evaluate(`${visible('[aria-labelledby="picks-are-in"]')}[0]?.innerText ?? ""`);
  check("Home says the picks are in", banner.includes("The picks are in!") && banner.includes("2 songs were revealed"), banner.replace(/\s+/g, " "));
  await sleep(1500);
  await kit.shot("home-picks-are-in");

  // 2. See the reveal: sealed posts unveil one at a time.
  await clickVisible("a", "See the reveal");
  await kit.waitFor(`location.pathname === "/feed" && location.search === "?reveal=1"`, 15000).catch(() => {});
  await kit.waitFor(`${visible("main [data-state]")}.length === 2`, 15000).catch(() => {});
  const firstStates = await cardStates();
  check("The reveal starts with the posts sealed", firstStates.length === 2 && firstStates.every((s) => s === "sealed"), firstStates.join(","));
  await kit.shot("feed-sealed");
  await kit.waitFor(`${visible("main [data-state]")}[0]?.dataset.state === "shown"`, 8000).catch(() => {});
  check("The first post unveils by itself", (await cardStates())[0] === "shown");
  await sleep(800);
  await kit.shot("feed-first-unveiled");
  await kit.evaluate(`${visible("main [data-state]")}[1]?.scrollIntoView({ block: "center" })`);
  await kit.waitFor(`${visible("main [data-state]")}.every((e) => e.dataset.state === "shown")`, 8000).catch(() => {});
  check("The next post unveils once it's on screen", (await cardStates()).every((s) => s === "shown"));
  check("A burst of confetti marks the end", await kit.evaluate(`document.querySelectorAll('[class*="animate-burst"]').length > 0`));
  check(
    "'Replay the reveal' is offered",
    await kit.evaluate(`${visible("main button")}.some((b) => b.textContent.includes("Replay the reveal") && !b.disabled)`),
  );
  await sleep(600);
  await kit.shot("feed-revealed");

  // 3. Back on Home, the card has gone (this device has watched it).
  await kit.goto("/", 6000);
  check("After watching, Home no longer says the picks are in", !(await kit.evaluate(`Boolean(${visible('[aria-labelledby="picks-are-in"]')}[0])`)));

  // 4. With your own pick in, the stereo is "on air".
  const mine = await spotifyPick("Bohemian Rhapsody Queen");
  await kit.admin.from("picks").insert({ ...mine, user_id: kit.userId, reveal_at: new Date(next).toISOString() });
  await kit.goto("/", 6000);
  check("With your song picked, the 'on air' light is on", await onAirShown());
  await kit.shot("home-on-air");

  // 5. Reduced motion: the posts are simply shown.
  await kit.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await kit.goto("/feed?reveal=1", 6000);
  check("With reduced motion, the posts are shown straight away", (await cardStates()).every((s) => s === "shown"));
  check(
    "...with no replay button",
    !(await kit.evaluate(`${visible("main button")}.some((b) => b.textContent.includes("Replay the reveal"))`)),
  );
  await kit.send("Emulation.setEmulatedMedia", { features: [] });

  const problems = kit.takeProblems();
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nAll reveal checks passed." : `\n${failures} reveal check(s) failed.`);
process.exitCode = failures ? 1 : 0;
