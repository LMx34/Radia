// Watches a reveal happen on Home: the last seconds (the stereo trembles and
// the numbers glow), the moment itself ("THE PICKS ARE IN!" and a burst of
// confetti), and afterwards (the countdown restarts and "The picks are in!"
// appears). It needs the dev server in its one-minute test mode, so a reveal
// happens every minute: start it with  DEV_REVEAL_EVERY_MINUTES=1 npm run dev
// Usage: node reveal-moment-check.mjs <project dir> <out dir>
import { sleep, spotifyPick, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
const MINUTE = 60 * 1000;

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}
const waitUntil = (time) => sleep(Math.max(0, time - Date.now()));

await withEdge({ projectDir, outDir }, async (kit) => {
  if (process.env.RADIA_BASE_URL) throw new Error("Run this against the local dev server only.");
  const oval = () => kit.evaluate(`document.querySelector('a[href="/pick"][aria-label]')?.innerText.replace(/\\s+/g, " ") ?? ""`);

  // The next reveal on the minute, with time to load first.
  let reveal = Math.ceil(Date.now() / MINUTE) * MINUTE;
  if (reveal - Date.now() < 25000) reveal += MINUTE;

  // A friend's song, to be revealed then.
  const friend = await kit.createExtraPerson("Robin Test");
  await kit.admin
    .from("picks")
    .insert({ ...(await spotifyPick("Mr Brightside The Killers")), user_id: friend.id, reveal_at: new Date(reveal).toISOString() });

  await kit.goto("/", 6000);
  if (!(await kit.evaluate(`document.body.innerText.includes("Test mode")`))) {
    throw new Error("The dev server isn't in test mode. Start it with DEV_REVEAL_EVERY_MINUTES=1 npm run dev");
  }

  // The last seconds.
  await waitUntil(reveal - 6000);
  check("In the last ten seconds, the stereo trembles", await kit.evaluate(`Boolean(document.querySelector('[class*="animate-stereo-shake"]'))`));
  check("...and the numbers glow red", await kit.evaluate(`Boolean(document.querySelector('a[href="/pick"] [class*="drop-shadow-"]'))`));
  check("...and the speaker pulses red", await kit.evaluate(`Boolean(document.querySelector('ellipse[stroke="#ff3347"]'))`));
  await kit.shot("moment-last-seconds");

  // The moment itself.
  await waitUntil(reveal + 1500);
  const during = await oval();
  check("At zero, the oval says THE PICKS ARE IN!", during.includes("THE PICKS") && during.includes("ARE IN!"), during);
  check("...with a burst of confetti and music notes", await kit.evaluate(`document.querySelectorAll('[class*="animate-burst"]').length > 10`));
  check("...and the needle at the end of the dial", await kit.evaluate(`([...document.querySelectorAll('svg line[stroke="#ff3347"]')].find((line) => !line.closest("[data-pull-refresh]"))?.style.transform ?? "").includes("translateX(156px)")`));
  await sleep(400);
  await kit.shot("moment-reveal");

  // Afterwards.
  await waitUntil(reveal + 14000);
  const after = await oval();
  check("Afterwards the countdown starts again", after.includes("COUNT") && after.includes("DOWN"), after);
  const banner = await kit.evaluate(`[...document.querySelectorAll('[aria-labelledby="picks-are-in"]')].find((e) => e.checkVisibility())?.innerText ?? ""`);
  check("...and Home says the picks are in", banner.includes("The picks are in!") && banner.includes("1 song was revealed"), banner.replace(/\s+/g, " "));
  await sleep(1500);
  // In test mode a "week" lasts a minute, so the needle is already on its way again.
  const expected = ((Date.now() - reveal) / MINUTE) * 156;
  const shift = await kit.evaluate(`parseFloat(([...document.querySelectorAll('svg line[stroke="#ff3347"]')].find((line) => !line.closest("[data-pull-refresh]"))?.style.transform ?? "").replace("translateX(", ""))`);
  check("...and the needle has swept back, to set off across the new week", Math.abs(shift - expected) < 10, `${shift?.toFixed?.(1)} vs ${expected.toFixed(1)}`);
  await kit.shot("moment-after");

  const problems = kit.takeProblems();
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nAll reveal-moment checks passed." : `\n${failures} reveal-moment check(s) failed.`);
process.exitCode = failures ? 1 : 0;
