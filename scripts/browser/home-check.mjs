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
  const first = await read();
  await sleep(2200);
  const second = await read();
  check("The countdown ticks", first !== second && /\d/.test(second), `${first} → ${second}`);
  await kit.shot("home");
  await kit.click('a[href="/pick"][aria-label]');
  await kit.waitFor(`location.pathname === "/pick"`, 15000).catch(() => {});
  check("Tapping the oval opens the picker", (await kit.evaluate("location.pathname")) === "/pick");
  const problems = kit.takeProblems();
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
});
console.log(failures === 0 ? "\nHome checks passed." : `\n${failures} Home check(s) failed.`);
process.exitCode = failures ? 1 : 0;
