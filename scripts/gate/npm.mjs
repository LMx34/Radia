// Runs npm from a Node script on Windows and Mac alike. Under `npm run`, npm
// says where its own script is (npm_execpath), so it can be started with
// Node directly; otherwise go through the shell, where `npm` is on the PATH.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const PROJECT_DIR = fileURLToPath(new URL("../..", import.meta.url));

export function runNpm(args, { capture = true } = {}) {
  const execPath = process.env.npm_execpath;
  const options = {
    cwd: PROJECT_DIR,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: capture ? "pipe" : "inherit",
  };
  const result =
    execPath && /\.(c?js|mjs)$/.test(execPath)
      ? spawnSync(process.execPath, [execPath, ...args], options)
      : spawnSync("npm", args, { ...options, shell: true });
  return {
    code: result.status ?? 1,
    output: `${result.stdout ?? ""}${result.stderr ?? ""}${result.error ? result.error.message : ""}`,
  };
}
