// PreToolUse hook: once a /feature or /refactor has locked its tests, Claude
// may not edit them, or the files that run the checks, on that branch.
//
// It reads the tool call (JSON on stdin) and the branch's run in
// .claude/tdd/<slug>/state.json. Outside a locked run it allows everything,
// and any error also allows (it must never get in the way of normal work).
//
// It's a speed bump, not the guard: a cleverly built command can get past
// it. The guard is `npm run lock-check`, which runs in the gate and in CI.
import { isAbsolute, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { CHECK_MACHINERY, matchesAny } from "../../scripts/gate/protected.mjs";
import { activeState } from "../../scripts/tdd/state.mjs";

const STATE_FOLDER = ".claude/tdd/";
const FILE_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const SHELL_TOOLS = new Set(["Bash", "PowerShell"]);

// Writing, moving or deleting files, in Bash, PowerShell or Node one-liners
// (case-insensitive everywhere; only paths are folded, and only on Windows).
const WRITES =
  /(^|[^=>\-0-9])>{1,2}(?![&=])|\b(sed|perl)\s+(-\w*\s+)*-\w*i|\btee\b|\b(cp|mv|rm|rmdir|del|copy|move|ren|truncate|install|ln)\b|set-content|add-content|out-file|remove-item|move-item|copy-item|new-item|rename-item|clear-content|\bgit\s+(checkout|restore|rm|mv|apply|stash|reset)\b|writefile|appendfile|unlink|\brmsync\b|\bpatch\b/i;
// Rewriting history could swap the lock commit for an edited one.
const REWRITES = /\bgit\b[^|;&\n]*\b(commit\b[^|;&\n]*--amend|rebase\b|reset\b[^|;&\n]*--hard|filter-branch|filter-repo|push\b[^|;&\n]*(--force|\s-f\b))/i;

const slash = (path) => path.replaceAll("\\", "/");

function repoPath(path, projectDir, windows) {
  const fold = (p) => (windows ? p.toLowerCase() : p);
  const absolute = isAbsolute(path) || /^[a-z]:[\\/]/i.test(path);
  const rel = absolute ? relative(projectDir, path) : path;
  return fold(slash(rel).replace(/^\.\//, ""));
}

// What to do with one tool call: { deny: false } or { deny: true, reason }.
export function decide({ toolName, toolInput, state, projectDir, windows = process.platform === "win32" }) {
  if (!state || state.phase !== "locked") return { deny: false };
  const fold = (p) => (windows ? p.toLowerCase() : p);
  const locked = (state.lockedPaths ?? []).map((p) => fold(slash(p)));
  const machinery = CHECK_MACHINERY.map(fold);
  const why = `The tests for "${state.slug}" are locked (commit ${String(state.lockCommit).slice(0, 7)}).`;
  const advice = "Change the code to make them pass, not the tests or the checks. If a locked test really is wrong, stop and ask the user.";

  if (FILE_TOOLS.has(toolName)) {
    const target = toolInput?.file_path ?? toolInput?.notebook_path;
    if (!target) return { deny: false };
    const path = repoPath(target, projectDir, windows);
    if (locked.includes(path)) return { deny: true, reason: `${why} ${path} is one of them. ${advice}` };
    if (matchesAny(path, machinery)) return { deny: true, reason: `${why} ${path} runs the checks, so it can't change until this run is finished. ${advice}` };
    if (path.startsWith(STATE_FOLDER)) return { deny: true, reason: `${why} Only scripts/tdd/state.mjs may change the run's state. ${advice}` };
    return { deny: false };
  }

  if (SHELL_TOOLS.has(toolName)) {
    const command = fold(slash(String(toolInput?.command ?? "")));
    if (REWRITES.test(command)) {
      return { deny: true, reason: `${why} Rewriting Git history (amend, rebase, hard reset, force push) could replace the lock commit, so it's blocked until this run is finished. ${advice}` };
    }
    if (!WRITES.test(command)) return { deny: false };
    const names = [
      ...locked,
      ...locked.map((p) => p.split("/").pop()),
      ...machinery.map((p) => p.replace(/\/$/, "")),
      STATE_FOLDER.replace(/\/$/, ""),
    ];
    const named = names.find((name) => command.includes(name));
    if (named) return { deny: true, reason: `${why} This command looks like it changes ${named}, which is locked. ${advice}` };
  }
  return { deny: false };
}

async function main() {
  try {
    let raw = "";
    for await (const chunk of process.stdin) raw += chunk;
    const input = JSON.parse(raw);
    const projectDir = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
    const state = activeState(projectDir);
    const { deny, reason } = decide({ toolName: input.tool_name, toolInput: input.tool_input, state, projectDir });
    if (deny) {
      process.stdout.write(
        JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }),
      );
    }
  } catch {
    // Allow: a broken hook must never stop normal work.
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
