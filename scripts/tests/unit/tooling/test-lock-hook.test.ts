// The test-lock hook (.claude/hooks/test-lock.mjs): after /feature or
// /refactor locks its tests, Claude can't edit them or the checks on that
// branch, but everything else works as normal.
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decide } from "../../../../.claude/hooks/test-lock.mjs";

const projectDir = join(process.cwd(), "radia");
const LOCKED = "scripts/tests/unit/posts/crown.test.ts";
const locked = {
  slug: "most-liked-crown",
  mode: "feature",
  branch: "ben/feat-most-liked-crown",
  phase: "locked",
  lockCommit: "0123456789abcdef",
  lockedPaths: [LOCKED],
};
const call = (toolName: string, toolInput: object, state: object | null = locked) =>
  decide({ toolName, toolInput, state, projectDir });
const shell = (command: string) => call("Bash", { command });

describe("the test server's results, at any time", () => {
  it("refuses writes to .test-runs/ with or without a locked run, but lets Claude read them", () => {
    for (const state of [null, locked]) {
      expect(call("Write", { file_path: join(projectDir, ".test-runs/results/abc.json") }, state).deny).toBe(true);
      expect(call("Edit", { file_path: ".test-runs/runs/x.json" }, state).reason).toMatch(/Only the test server writes/);
      expect(call("Bash", { command: "rm -rf .test-runs" }, state).deny).toBe(true);
      expect(call("PowerShell", { command: "Set-Content .test-runs/results/a.json '{}'" }, state).deny).toBe(true);
    }
    expect(call("Bash", { command: "cat .test-runs/runs/x.json" }, null)).toEqual({ deny: false });
    expect(call("Read", { file_path: join(projectDir, ".test-runs/runs/x.json") }, null)).toEqual({ deny: false });
  });
});

describe("outside a locked run", () => {
  it("allows everything when there's no run, or its tests aren't locked yet", () => {
    expect(call("Edit", { file_path: join(projectDir, LOCKED) }, null)).toEqual({ deny: false });
    expect(call("Write", { file_path: join(projectDir, LOCKED) }, { ...locked, phase: "tests" })).toEqual({ deny: false });
    expect(call("Bash", { command: `rm ${LOCKED}` }, { ...locked, phase: "done" })).toEqual({ deny: false });
  });
});

describe("file tools in a locked run", () => {
  it("refuses Edit, Write, MultiEdit and NotebookEdit on a locked test, by absolute or relative path", () => {
    for (const tool of ["Edit", "Write", "MultiEdit"]) {
      const result = call(tool, { file_path: join(projectDir, LOCKED) });
      expect(result.deny, tool).toBe(true);
      expect(result.reason).toMatch(/most-liked-crown.*locked.*0123456/);
      expect(result.reason).toMatch(/ask the user/);
    }
    expect(call("Edit", { file_path: LOCKED }).deny).toBe(true);
    expect(call("NotebookEdit", { notebook_path: join(projectDir, LOCKED) }).deny).toBe(true);
  });

  it("refuses the files that run the checks, and the run's own state", () => {
    for (const path of ["vitest.config.mts", "scripts/tests/unit/support/fake-supabase.ts", "scripts/gate/run.mjs", ".github/workflows/ci.yml", ".claude/tdd/most-liked-crown/state.json"]) {
      expect(call("Write", { file_path: join(projectDir, path) }).deny, path).toBe(true);
    }
  });

  it("allows the code, other tests and package.json", () => {
    for (const path of ["src/features/posts/crown.ts", "scripts/tests/unit/posts/likes.test.ts", "package.json"]) {
      expect(call("Edit", { file_path: join(projectDir, path) }), path).toEqual({ deny: false });
    }
  });
});

describe("shell commands in a locked run", () => {
  it("refuses commands that write to, move or delete a locked test, by path or by name", () => {
    for (const command of [
      `echo "it.skip" > ${LOCKED}`,
      `sed -i 's/toBe(3)/toBe(2)/' ${LOCKED}`,
      `rm ${LOCKED}`,
      `git checkout main -- ${LOCKED}`,
      `node -e "require('fs').writeFileSync('${LOCKED}', '')"`,
      `Set-Content -Path scripts\\tests\\unit\\posts\\crown.test.ts -Value ''`,
      `cd scripts/tests/unit/posts && cp other.ts crown.test.ts`,
    ]) {
      expect(shell(command).deny, command).toBe(true);
    }
  });

  it("refuses mixed-case writes on macOS and Linux too, where paths aren't folded", () => {
    const unix = (command: string) => decide({ toolName: "Bash", toolInput: { command }, state: locked, projectDir, windows: false });
    expect(unix(`node -e "require('fs').writeFileSync('${LOCKED}', '')"`).deny).toBe(true);
    expect(unix(`node -e "fs.appendFileSync('${LOCKED}', 'x')"`).deny).toBe(true);
    expect(unix("git commit --Amend").deny).toBe(true);
    expect(unix(`cat ${LOCKED}`).deny).toBe(false);
  });

  it("refuses writing to the checks or the run's state from the shell", () => {
    expect(shell("echo '' > vitest.config.mts").deny).toBe(true);
    expect(shell("rm -rf .claude/tdd").deny).toBe(true);
  });

  it("refuses rewriting Git history while locked", () => {
    for (const command of ["git commit --amend --no-edit", "git rebase -i main", "git reset --hard HEAD~2", "git push --force", "git push -f origin x"]) {
      expect(shell(command).deny, command).toBe(true);
    }
  });

  it("allows reading and running the locked tests, and ordinary work", () => {
    for (const command of [
      `cat ${LOCKED}`,
      `npm test -- ${LOCKED} 2>&1 | tail -20`,
      `npm run red-check -- --expect fail ${LOCKED}`,
      `git diff main -- ${LOCKED}`,
      "echo hello > notes.txt",
      "git commit -m 'Crown the most-liked post'",
      "git push -u origin ben/feat-most-liked-crown",
      "node scripts/tdd/state.mjs reject code",
    ]) {
      expect(shell(command), command).toEqual({ deny: false });
    }
  });
});

it("ignores other tools", () => {
  expect(call("Read", { file_path: join(projectDir, LOCKED) })).toEqual({ deny: false });
  expect(call("Grep", { pattern: "x", path: LOCKED })).toEqual({ deny: false });
});
