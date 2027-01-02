#!/usr/bin/env node
// Radia's test server: the one place Claude (the main session and every
// agent) runs the project's checks. It's a local MCP server over stdio,
// started by Claude Code from .mcp.json as "radia-tests".
//
// Each run is recorded against a fingerprint of the exact code it ran on,
// with that code's diff from main. Asking again for the same code gives back
// the recorded result straight away, so agents can rely on each other's runs
// instead of repeating them. The how and why: .claude/rules/test-server.md.
//
// Tools:
//   run_checks       lint, typecheck, unit, logic, build, lock-check, audit, db, db-shared (or a preset)
//   red_check        npm run red-check for some test files
//   run_script       test:notifications, test:feed-position, test:link-previews
//   run_review_test  a code-reviewer's own script in .review-tests/
//   lookup           what's recorded for some code (working tree, commit, or base + diff), without running anything
//   get_run          a run's report (and wait for it to finish)
//   get_log          a check's full output, searched or paged
//   get_diff         the code a run tested, as a diff from main
//   list_runs        recent runs
//   compare_runs     what changed between two runs' code and results
import { existsSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { commitTree, describePlace, git, diffTree, envHash, folderHash, resolveWorktree, treesChanged, workingTreeTree } from "./fingerprint.mjs";
import { renderRun, renderRunLine } from "./report.mjs";
import { Runner } from "./runner.mjs";
import { CHECK_STEPS, PRESETS, redCheckSteps, STEPS } from "./steps.mjs";
import { isFresh, Store } from "./store.mjs";

const capitalDrive = (path) => path.replace(/^[a-z]:/, (drive) => drive.toUpperCase());
export const PROJECT_DIR = capitalDrive(fileURLToPath(new URL("../..", import.meta.url))).replace(/[\\/]$/, "");

const DEFAULT_WAIT = 540;

const text = (body) => ({ content: [{ type: "text", text: body }] });
const refuse = (body) => ({ content: [{ type: "text", text: body }], isError: true });

// Waits up to `seconds` for a run, then reports it, finished or not.
async function report(ctx, run, done, seconds) {
  if (done) {
    let timer;
    await Promise.race([done, new Promise((r) => (timer = setTimeout(r, Math.max(0, seconds) * 1000)))]);
    clearTimeout(timer);
  }
  const latest = ctx.store.getRun(run.id) ?? run;
  return text(renderRun(latest, { code: ctx.store.getCode(latest.tree), holder: ctx.store.lockHolder() }));
}

const waitSeconds = z.number().int().min(0).max(3000).optional().describe(`How long to wait for the run before returning (default ${DEFAULT_WAIT}). A run still going carries on; get_run picks it up.`);
const worktree = z.string().optional().describe("A git worktree of this repository to run in (absolute, or relative to the repo root). Default: the main checkout.");
const requestedBy = z.string().max(60).optional().describe('Who is asking: "main", "test-writer", "test-reviewer" or "code-reviewer". Shown in the run\'s record.');

export function createTools({ projectDir = PROJECT_DIR, store, runner }) {
  const ctx = { projectDir, store, runner };

  return {
    run_checks: {
      description:
        "Run the project's checks (what npm run gate runs) on the code as it is now, or get back the recorded result if this exact code was already checked. Use this, not npm commands. Presets: fast (lint, typecheck, unit), gate, gate-db, no-build. Results for the same code are reused unless you ask for a fresh run and say why. db runs the database rules on this computer's own database (Docker); db-shared runs them on the shared test project, for once before a migration is merged, or when there's no Docker.",
      inputSchema: {
        preset: z.enum(Object.keys(PRESETS)).optional().describe("A group of checks, like npm run gate's options. Default: gate."),
        steps: z.array(z.enum(CHECK_STEPS)).optional().describe("Specific checks instead of a preset, in order."),
        unit_files: z.array(z.string()).optional().describe("Run only these unit test files (scripts/tests/unit/…) in the unit step."),
        fresh: z
          .object({ steps: z.array(z.enum(CHECK_STEPS)).min(1), reason: z.string().min(10) })
          .optional()
          .describe("Run these checks again even if a valid result exists, for example a database check that failed oddly. The reason is recorded."),
        worktree,
        requested_by: requestedBy,
        wait_seconds: waitSeconds,
      },
      handler: async (input) => {
        const dir = resolveWorktree(projectDir, input.worktree);
        const names = input.steps?.length ? input.steps : PRESETS[input.preset ?? "gate"];
        const steps = names.map((step) => ({ step, args: step === "unit" && input.unit_files?.length ? { files: input.unit_files } : {} }));
        const fresh = Object.fromEntries((input.fresh?.steps ?? []).map((s) => [s, input.fresh.reason]));
        const { run, done } = runner.start({ dir, kind: "checks", steps, fresh, requestedBy: input.requested_by });
        return report(ctx, run, done, input.wait_seconds ?? DEFAULT_WAIT);
      },
    },

    red_check: {
      description:
        "Run npm run red-check on some test files: with expect 'fail', every new test must fail on an assertion (a /feature before the code exists); with 'pass', everything must pass (a /refactor). Reuses the recorded result for the same code, files and main. With scripts/tests/database/rules.mjs among the files, the report also lists that script's own failures, so there's no need to run the db check as well.",
      inputSchema: {
        expect: z.enum(["fail", "pass"]),
        files: z.array(z.string()).min(1).describe("Test files, repo-relative (scripts/tests/…)."),
        shared_db: z.boolean().optional().describe("Run the database rules on the shared test project instead of this computer's own database. Only when there's no Docker."),
        fresh_reason: z.string().min(10).optional().describe("Run again even if a valid result exists, and why."),
        worktree,
        requested_by: requestedBy,
        wait_seconds: waitSeconds,
      },
      handler: async (input) => {
        const dir = resolveWorktree(projectDir, input.worktree);
        const steps = redCheckSteps({ dir, expect: input.expect, files: input.files, sharedDb: input.shared_db });
        const { run, done } = runner.start({
          dir,
          kind: "red-check",
          steps,
          fresh: input.fresh_reason ? Object.fromEntries(steps.map((s) => [s.step, input.fresh_reason])) : {},
          requestedBy: input.requested_by,
        });
        return report(ctx, run, done, input.wait_seconds ?? DEFAULT_WAIT);
      },
    },

    run_script: {
      description:
        "Run one of the test scripts that need a dev server or a preview: notifications (npm run test:notifications), feed-position (needs npm run dev on the weekly schedule) or link-previews (args: [a branch's preview address], or nothing for npm run dev). Results last 30 minutes for the same code and arguments. Never the live site.",
      inputSchema: {
        script: z.enum(["notifications", "feed-position", "link-previews"]),
        args: z.array(z.string()).optional().describe("Passed after --, for example a preview address for link-previews."),
        fresh_reason: z.string().min(10).optional(),
        worktree,
        requested_by: requestedBy,
        wait_seconds: waitSeconds,
      },
      handler: async (input) => {
        const args = input.args ?? [];
        if (args.some((a) => /--live|radia-omega\.vercel\.app/i.test(a))) {
          return refuse("Refused: the test scripts only run against the test project, a dev server or a branch's preview, never the live site (CLAUDE.md).");
        }
        const dir = resolveWorktree(projectDir, input.worktree);
        const { run, done } = runner.start({
          dir,
          kind: "script",
          steps: [{ step: input.script, args: { args } }],
          fresh: input.fresh_reason ? { [input.script]: input.fresh_reason } : {},
          requestedBy: input.requested_by,
        });
        return report(ctx, run, done, input.wait_seconds ?? DEFAULT_WAIT);
      },
    },

    run_review_test: {
      description:
        "Run one of the code-reviewer's own test scripts from .review-tests/ with Node, and record its result against the code under review and the script's folder. Its PASS/FAIL lines are read like the project's own scripts.",
      inputSchema: {
        path: z.string().describe("The script, repo-relative, under .review-tests/ (for example .review-tests/ben-feat-x/caption-limit.mjs)."),
        fresh_reason: z.string().min(10).optional(),
        worktree,
        requested_by: requestedBy,
        wait_seconds: waitSeconds,
      },
      handler: async (input) => {
        const dir = resolveWorktree(projectDir, input.worktree);
        const absolute = resolve(isAbsolute(input.path) ? input.path : join(dir, input.path));
        const rel = relative(dir, absolute).replaceAll("\\", "/");
        if (!rel.startsWith(".review-tests/") || rel.includes("../") || !/\.(mjs|cjs|js|ts|mts)$/.test(rel)) {
          return refuse("Only scripts (.mjs, .js, .ts) inside .review-tests/ can be run this way.");
        }
        if (!existsSync(absolute)) return refuse(`${rel} doesn't exist.`);
        const folder = join(dir, ...rel.split("/").slice(0, 2));
        const { run, done } = runner.start({
          dir,
          kind: "review",
          steps: [{ step: "review", args: { path: rel }, extra: { reviewFolderHash: folderHash(folder) } }],
          fresh: input.fresh_reason ? { review: input.fresh_reason } : {},
          requestedBy: input.requested_by,
        });
        return report(ctx, run, done, input.wait_seconds ?? DEFAULT_WAIT);
      },
    },

    lookup: {
      description:
        "What's already recorded for some code, without running anything. Give nothing for the working tree as it is now, a commit, or a base commit plus a diff (for example the output of git diff <base>). The same code gives the same fingerprint however it's named, so a diff that matches tested code finds its results.",
      inputSchema: {
        commit: z.string().optional().describe("A commit (sha, branch or tag)."),
        base: z.string().optional().describe("With diff: the commit the diff applies to."),
        diff: z.string().optional().describe("With base: a unified diff, as git diff prints it (use --binary for binary files)."),
        red_check: z.object({ expect: z.enum(["fail", "pass"]), files: z.array(z.string()).min(1), shared_db: z.boolean().optional() }).optional().describe("Also look up a red check (shared_db: one made on the shared test project)."),
        worktree,
      },
      handler: async (input) => {
        const dir = resolveWorktree(projectDir, input.worktree);
        if ((input.base && !input.diff) || (input.diff && !input.base)) return refuse("Give base and diff together.");
        const place = describePlace(dir);
        let tree;
        let head = place.head;
        let named;
        if (input.diff) {
          tree = diffTree(dir, input.base, input.diff);
          head = null;
          named = `${input.base.slice(0, 12)} + the diff given`;
        } else if (input.commit) {
          tree = commitTree(dir, input.commit);
          head = git(dir, ["rev-parse", "--verify", `${input.commit}^{commit}`]);
          named = `commit ${input.commit}`;
        } else {
          tree = workingTreeTree(dir);
          named = "the working tree as it is now";
        }
        const snap = { tree, env: envHash(dir), node: process.version, head, main: place.main };
        const lines = [`Code: ${named} · fingerprint ${tree.slice(0, 12)}`];
        const known = store.getCode(tree);
        if (known) lines.push(`First seen on ${known.branch} @ ${String(known.head).slice(0, 7)}${known.dirty ? " + uncommitted changes" : ""}, ${known.files.length} file(s) changed from ${known.baseRef}.`);
        lines.push("");
        const wanted = CHECK_STEPS.map((step) => ({ step, args: {} }));
        if (input.red_check) wanted.push(...redCheckSteps({ dir, expect: input.red_check.expect, files: input.red_check.files, sharedDb: input.red_check.shared_db }).filter((s) => s.step === "red-check"));
        let any = false;
        for (const { step, args, after } of wanted) {
          if (step === "lock-check" && !head) {
            lines.push(`  ? ${STEPS[step].label.padEnd(16)} can't be looked up for a diff (it depends on the commits)`);
            continue;
          }
          const before = after ? store.getResult(runner.keyFor(snap, after, {})) : null;
          const key = runner.keyFor(snap, step, args, before ? { before: before.runId } : {});
          const result = store.getResult(key);
          if (!result) {
            lines.push(`  · ${STEPS[step].label.padEnd(16)} not run on this code`);
            continue;
          }
          any = true;
          // A red check is only as good as the database run it judged.
          const state = isFresh(result) && (!after || isFresh(before)) ? result.status : "expired";
          lines.push(`  ${state === "pass" ? "✓" : state === "expired" ? "⌛" : "✗"} ${STEPS[step].label.padEnd(16)} ${state.padEnd(7)} ${result.summary ?? ""}  [run ${result.runId}]`);
        }
        const runs = store.listRuns().filter((r) => r.tree === tree).slice(0, 5);
        if (runs.length) lines.push("", "Runs on this code:", ...runs.map((r) => `  ${renderRunLine(r)}`));
        lines.push("", any ? "Use get_run({ run_id }) for a run's full report." : "Nothing recorded for this code yet.");
        return text(lines.join("\n"));
      },
    },

    get_run: {
      description: "A run's report in the standard format. With step, every failure of that check. With wait_seconds, waits for a run that's still going.",
      inputSchema: {
        run_id: z.string(),
        step: z.string().optional(),
        wait_seconds: z.number().int().min(0).max(3000).optional(),
      },
      handler: async (input) => {
        const run = store.getRun(input.run_id);
        if (!run) return refuse(`No run ${input.run_id} (list_runs shows recent ones).`);
        if (run.status === "running" && input.wait_seconds) {
          const done = runner.pending.get(run.id);
          if (done) return report(ctx, run, done, input.wait_seconds);
          // Another server process is running it: poll its record.
          const until = Date.now() + input.wait_seconds * 1000;
          while (Date.now() < until && store.getRun(run.id)?.status === "running") await new Promise((r) => setTimeout(r, 2000));
        }
        const latest = store.getRun(run.id);
        return text(renderRun(latest, { code: store.getCode(latest.tree), step: input.step ?? null, holder: store.lockHolder() }));
      },
    },

    get_log: {
      description:
        "A check's full output from a run. With grep (a case-insensitive regular expression), only matching lines and 2 lines around each; otherwise the last 200 lines, or from offset. A check reused from an earlier run is read from that run.",
      inputSchema: {
        run_id: z.string(),
        step: z.string(),
        grep: z.string().optional(),
        offset: z.number().int().min(1).optional().describe("First line to show (1-based)."),
        limit: z.number().int().min(1).max(2000).optional(),
      },
      handler: async (input) => {
        const run = store.getRun(input.run_id);
        if (!run) return refuse(`No run ${input.run_id}.`);
        const entry = run.steps.find((s) => s.step === input.step);
        if (!entry) return refuse(`Run ${run.id} has no step "${input.step}". Its steps: ${run.steps.map((s) => s.step).join(", ")}.`);
        const source = entry.fromRun ?? run.id;
        const log = store.readLog(source, `${input.step}.log`);
        if (log === null) return refuse(`No log for ${input.step} in run ${source} (it may not have started, or it was tidied away after 30 days).`);
        const lines = log.split(/\r?\n/);
        const limit = input.limit ?? 200;
        let shown;
        if (input.grep) {
          let pattern;
          try {
            pattern = new RegExp(input.grep, "i");
          } catch (error) {
            return refuse(`That isn't a valid regular expression: ${error.message}`);
          }
          const keep = new Set();
          lines.forEach((l, i) => {
            if (pattern.test(l)) for (let j = Math.max(0, i - 2); j <= Math.min(lines.length - 1, i + 2); j += 1) keep.add(j);
          });
          shown = [...keep].sort((a, b) => a - b).slice(0, limit).map((i) => `${String(i + 1).padStart(5)}  ${lines[i]}`);
          if (!shown.length) shown = ["(no matching lines)"];
        } else {
          const start = input.offset ? input.offset - 1 : Math.max(0, lines.length - limit);
          shown = lines.slice(start, start + limit).map((l, i) => `${String(start + i + 1).padStart(5)}  ${l}`);
        }
        return text(`Log of ${input.step} from run ${source} (${lines.length} lines)\n\n${shown.join("\n")}`);
      },
    },

    get_diff: {
      description: "The code a run tested, as a diff from the commit where its branch left main. With path, only the files whose path contains it; with stat_only, just the list of changed files.",
      inputSchema: {
        run_id: z.string().optional(),
        fingerprint: z.string().optional().describe("A full fingerprint (tree hash), instead of run_id."),
        path: z.string().optional(),
        stat_only: z.boolean().optional(),
        offset: z.number().int().min(0).optional().describe("Character offset into a long diff."),
      },
      handler: async (input) => {
        const tree = input.fingerprint ?? store.getRun(input.run_id ?? "")?.tree;
        if (!tree) return refuse("Give a run_id or a fingerprint.");
        const code = store.getCode(tree);
        const patch = store.readPatch(tree);
        if (!code || patch === null) return refuse(`Nothing stored for fingerprint ${tree.slice(0, 12)}.`);
        const header = `Fingerprint ${tree.slice(0, 12)} · ${code.branch} @ ${String(code.head).slice(0, 7)}${code.dirty ? " + uncommitted changes" : ""} · diff from ${code.baseRef} at ${String(code.base).slice(0, 7)}`;
        if (input.stat_only) return text(`${header}\n\n${code.files.join("\n") || "(no changes from main)"}`);
        let body = patch;
        if (input.path) {
          body = patch
            .split(/^(?=diff --git )/m)
            .filter((chunk) => chunk.split("\n")[0].includes(input.path))
            .join("");
        }
        const max = 60_000;
        const start = input.offset ?? 0;
        const slice = body.slice(start, start + max);
        const more = body.length > start + max ? `\n\n… ${body.length - start - max} more characters: call again with offset ${start + max}.` : "";
        return text(`${header}\n\n${slice || "(empty diff)"}${more}`);
      },
    },

    list_runs: {
      description: "Recent runs, newest first, one line each (* marks a reused result, + uncommitted changes).",
      inputSchema: {
        branch: z.string().optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
      handler: async (input) => {
        const runs = store
          .listRuns()
          .filter((r) => !input.branch || r.branch === input.branch)
          .slice(0, input.limit ?? 20);
        return text(runs.length ? runs.map((r) => renderRunLine(r)).join("\n") : "No runs recorded yet.");
      },
    },

    compare_runs: {
      description: "What changed between two runs: the files that differ between the code each ran on, and each check's result side by side.",
      inputSchema: { from_run: z.string(), to_run: z.string() },
      handler: async (input) => {
        const a = store.getRun(input.from_run);
        const b = store.getRun(input.to_run);
        if (!a || !b) return refuse("Both runs must exist (list_runs shows recent ones).");
        const changed = a.tree === b.tree ? [] : treesChanged(projectDir, a.tree, b.tree);
        const lines = [
          `From ${a.id} (${a.branch} @ ${String(a.head).slice(0, 7)}, fingerprint ${a.tree.slice(0, 12)})`,
          `To   ${b.id} (${b.branch} @ ${String(b.head).slice(0, 7)}, fingerprint ${b.tree.slice(0, 12)})`,
          "",
          a.tree === b.tree ? "Same code." : `Files changed between them (${changed.length}):`,
          ...changed.map((f) => `  ${f}`),
          "",
          "Checks:",
        ];
        const steps = [...new Set([...a.steps, ...b.steps].map((s) => s.step))];
        for (const step of steps) {
          const before = a.steps.find((s) => s.step === step);
          const after = b.steps.find((s) => s.step === step);
          lines.push(`  ${step.padEnd(14)} ${(before?.status ?? "-").padEnd(8)} → ${after?.status ?? "-"}`);
        }
        return text(lines.join("\n"));
      },
    },
  };
}

async function main() {
  const store = new Store(join(PROJECT_DIR, ".test-runs"));
  store.prune();
  const runner = new Runner({ projectDir: PROJECT_DIR, store });
  runner.markInterrupted();

  const server = new McpServer({ name: "radia-tests", version: "1.0.0" });
  for (const [name, tool] of Object.entries(createTools({ store, runner }))) {
    server.registerTool(name, { description: tool.description, inputSchema: tool.inputSchema }, async (input) => {
      try {
        return await tool.handler(input ?? {});
      } catch (error) {
        return refuse(`The test server couldn't do that: ${error.message}`);
      }
    });
  }
  await server.connect(new StdioServerTransport());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
