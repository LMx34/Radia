// Every check a pull request needs, in one command: npm run gate.
// It runs the same npm scripts as GitHub's CI (.github/workflows/ci.yml),
// so a green gate here means green checks there.
//
//   npm run gate                 lint, types, unit + logic tests, build, lock check, audit
//   npm run gate -- --fast       lint, types and unit tests only (while coding)
//   npm run gate -- --no-build   everything except the build
//   npm run gate -- --db         also the database rules (npm run test:db, on the local database: needs Docker)
//
// The audit is for information only, as in CI: it warns but never fails.
import { runNpm } from "./npm.mjs";

const args = process.argv.slice(2);
const fast = args.includes("--fast");
const build = !fast && !args.includes("--no-build");
const db = args.includes("--db");

const steps = [
  { name: "lint", npm: ["run", "lint"] },
  { name: "typecheck", npm: ["run", "typecheck"] },
  { name: "unit tests", npm: ["test"] },
  !fast && { name: "logic tests", npm: ["run", "test:logic"] },
  build && { name: "build", npm: ["run", "build"] },
  !fast && { name: "lock check", npm: ["run", "lock-check"] },
  db && { name: "database rules", npm: ["run", "test:db"] },
  !fast && { name: "audit", npm: ["audit", "--audit-level=high"], warnOnly: true },
].filter(Boolean);

const results = [];
for (const step of steps) {
  if (process.stdout.isTTY) process.stdout.write(`… ${step.name}`);
  const started = Date.now();
  const { code, output } = runNpm(step.npm);
  const seconds = Math.round((Date.now() - started) / 1000);
  const status = code === 0 ? "pass" : step.warnOnly ? "warn" : "fail";
  results.push({ ...step, status, seconds });
  const mark = { pass: "✓", warn: "!", fail: "✗" }[status];
  process.stdout.write(`\r${mark} ${step.name} (${seconds}s)\n`);
  if (status !== "pass") {
    const tail = output.trim().split(/\r?\n/).slice(-25).join("\n");
    console.log(tail.replace(/^/gm, "    "));
  }
}

const failed = results.filter((r) => r.status === "fail");
const warned = results.filter((r) => r.status === "warn");
console.log(
  failed.length
    ? `\nGate: FAILED (${failed.map((r) => r.name).join(", ")})`
    : `\nGate: passed${warned.length ? ` (warnings: ${warned.map((r) => r.name).join(", ")})` : ""}`,
);
process.exitCode = failed.length ? 1 : 0;
