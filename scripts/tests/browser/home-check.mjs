// Quick check of Home: countdown ticking, tap opens the picker, no errors.
// Usage: node home-check.mjs <project dir> <out dir>
import { sleep, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

await withEdge({ projectDir, outDir }, async (kit) => {
  await kit.goto("/", 5000);
  check("Home opens for a logged-in person", (await kit.evaluate("location.pathname")) === "/");
  const read = () => kit.evaluate(`document.querySelector('a[href="/pick"][aria-label]')?.innerText.replace(/\\s+/g, " ") ?? ""`);
  // The stereo's moving parts (Stage 4): the needle and the left knob.
  const needle = () =>
    kit.evaluate(`parseFloat(([...document.querySelectorAll('svg line[stroke="#ff3347"]')].find((line) => !line.closest("[data-pull-refresh]"))?.style.transform ?? "").replace("translateX(", ""))`);
  const knob = () =>
    kit.evaluate(`(document.querySelectorAll('svg line[stroke="#2a1450"]')[0]?.style.transform ?? "")`);
  const first = await read();
  const knobBefore = await knob();
  await sleep(2200);
  const second = await read();
  check("The countdown ticks", first !== second && /\d/.test(second), `${first} → ${second}`);
  const shift = await needle();
  check("The tuning needle sits along the dial (it travels through the week)", shift >= 0 && shift <= 156, String(shift));
  check("The left knob ticks round with the seconds", knobBefore !== (await knob()), knobBefore);
  await kit.shot("home");
  await kit.click('a[href="/pick"][aria-label]');
  await kit.waitFor(`location.pathname === "/pick"`, 15000).catch(() => {});
  check("Tapping the oval opens the picker", (await kit.evaluate("location.pathname")) === "/pick");
  const problems = kit.takeProblems();
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
});
console.log(failures === 0 ? "\nHome checks passed." : `\n${failures} Home check(s) failed.`);
process.exitCode = failures ? 1 : 0;
