// Checks the show/hide password eye on the log-in and sign-up screens (logged out).
// Usage: node password-check.mjs <project dir> <out dir>
import { withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

await withEdge({ projectDir, outDir }, async (kit) => {
  await kit.send("Network.clearBrowserCookies");
  for (const page of ["/login", "/signup"]) {
    await kit.goto(page, 4000);
    check(`${page}: logged-out visitors see it`, (await kit.evaluate("location.pathname")) === page);
    const type = () => kit.evaluate(`document.querySelector('input[name=password]').type`);
    const label = () =>
      kit.evaluate(`document.querySelector('button[aria-controls=password]')?.getAttribute('aria-label')`);
    check(`${page}: the password starts hidden`, (await type()) === "password" && (await label()) === "Show password");
    await kit.click("input[name=password]");
    await kit.type("secret-pass-123");
    await kit.click("button[aria-controls=password]");
    check(`${page}: tapping the eye shows it`, (await type()) === "text" && (await label()) === "Hide password");
    check(
      `${page}: what was typed is kept`,
      (await kit.evaluate(`document.querySelector('input[name=password]').value`)) === "secret-pass-123",
    );
    await kit.shot(`${page.slice(1)}-password-shown`);
    await kit.click("button[aria-controls=password]");
    check(`${page}: tapping again hides it`, (await type()) === "password" && (await label()) === "Show password");
  }
  const problems = kit.takeProblems();
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nPassword checks passed." : `\n${failures} password check(s) failed.`);
process.exitCode = failures ? 1 : 0;
