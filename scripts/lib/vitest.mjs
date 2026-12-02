// Starts Vitest (npm test). On Windows, a terminal opened in c:\ rather than
// C:\ (VS Code's often is) makes Vitest load itself twice and fail with
// "failed to find the runner", so it's started from the same folder with the
// drive letter in capitals. Anything after `npm test --` is passed on.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const capitalDrive = (path) => path.replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const projectDir = capitalDrive(fileURLToPath(new URL("../..", import.meta.url)));
const vitest = `${projectDir}node_modules/vitest/vitest.mjs`;

const { status, error } = spawnSync(process.execPath, [vitest, ...process.argv.slice(2)], {
  cwd: projectDir,
  stdio: "inherit",
});
if (error) console.error(error.message);
process.exit(status ?? 1);
