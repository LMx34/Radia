// Runs checks for the test server, or hands back a result it already has.
//
// For each check in a request:
//   1. Work out its cache key from the code's fingerprint (fingerprint.mjs)
//      and whatever else it depends on (steps.mjs).
//   2. A result that's still valid for that key is reused as it is.
//   3. Otherwise wait for the lock (one check at a time on this computer),
//      look again (someone may have just run it), then run it.
//   4. Before and after running, take the fingerprint again. If the files
//      changed in between, the result is marked stale and isn't cached: it
//      wouldn't be clear which code it was for.
// A check that reads only some files (`inputs` in steps.mjs) is keyed, and
// judged stale, by those files alone.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, createWriteStream, existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describePlace, diffFrom, envHash, partOfTree, workingTreeTree } from "./fingerprint.mjs";
import { stripAnsi, tail } from "./parse.mjs";
import { NOT_RUN, STEPS, ttlFor } from "./steps.mjs";
import { cacheKey, isAlive, isFresh, newRunId } from "./store.mjs";

const MAX_KEPT_OUTPUT = 32 * 1024 * 1024;

// npm, started through Node where we can find it (so arguments need no
// shell quoting), otherwise through the shell.
function npmCommand(args) {
  const candidates = [
    join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js"),
    join(dirname(process.execPath), "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"),
  ];
  const cli = candidates.find((path) => existsSync(path));
  if (cli) return { file: process.execPath, args: [cli, ...args], shell: false };
  const quote = (a) => (/[\s"]/.test(a) ? `"${a.replaceAll('"', '\\"')}"` : a);
  return { file: "npm", args: args.map(quote), shell: true };
}

function stopTree(child) {
  if (!child.pid) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
  else {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  }
}

// Runs one command, writing its output to `logFile` as it goes.
export function execute(command, { cwd, logFile, timeoutMs, env }) {
  const target = command.npm ? npmCommand(command.npm) : { file: process.execPath, args: command.node, shell: false };
  return new Promise((resolvePromise) => {
    const started = Date.now();
    const log = createWriteStream(logFile);
    log.write(`$ ${command.npm ? `npm ${command.npm.join(" ")}` : `node ${command.node.join(" ")}`}\n(in ${cwd})\n\n`);
    let output = "";
    let timedOut = false;
    const child = spawn(target.file, target.args, {
      cwd,
      shell: target.shell,
      detached: process.platform !== "win32",
      windowsHide: true,
      env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1", ...env, ...(command.env ?? {}) },
    });
    const take = (chunk) => {
      const text = chunk.toString();
      log.write(text);
      if (output.length < MAX_KEPT_OUTPUT) output += text;
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    const timer = setTimeout(() => {
      timedOut = true;
      stopTree(child);
    }, timeoutMs);
    const finish = (code, error) => {
      clearTimeout(timer);
      if (error) take(`\n${error.message}\n`);
      const seconds = Math.round((Date.now() - started) / 1000);
      log.end(`\n[exit code ${code ?? "none"}${timedOut ? ", stopped: too slow" : ""}, ${seconds}s]\n`, () =>
        resolvePromise({ code: code ?? 1, output: stripAnsi(output), timedOut, seconds }),
      );
    };
    child.on("error", (error) => finish(1, error));
    child.on("close", (code) => finish(code));
  });
}

export class Runner {
  constructor({ projectDir, store }) {
    this.projectDir = projectDir;
    this.store = store;
    this.pending = new Map(); // run id → promise of the finished run
  }

  // The code in `dir` right now, recorded with its diff from main.
  snapshot(dir) {
    const tree = workingTreeTree(dir);
    const place = describePlace(dir);
    const snap = { tree, env: envHash(dir), node: process.version, ...place, dirty: tree !== place.headTree };
    if (!this.store.getCode(tree)) {
      const { patch, files } = diffFrom(dir, place.mergeBase, tree);
      this.store.saveCode(
        {
          tree,
          branch: place.branch,
          head: place.head,
          dirty: snap.dirty,
          base: place.mergeBase,
          baseRef: place.mainRef,
          files,
          firstSeen: new Date().toISOString(),
        },
        patch,
      );
    }
    return snap;
  }

  keyFor(snap, step, args, extra = {}) {
    const def = STEPS[step];
    const k = { head: snap.head, main: snap.main, ...extra };
    return cacheKey({
      step,
      args,
      tree: this.codeFor(step, snap.tree),
      env: def.usesEnvFiles === false ? "" : snap.env,
      node: snap.node,
      extra: def.extraKey ? def.extraKey(k) : [],
    });
  }

  // The fingerprint of the code a check depends on: all of it, or its `inputs`.
  codeFor(step, tree) {
    const { inputs } = STEPS[step];
    return inputs ? partOfTree(this.projectDir, tree, inputs) : tree;
  }

  // Starts a run. `steps` is [{ step, args, extra }], `fresh` maps a step to
  // the reason it must run again even if a valid result exists. A step may be
  // `after` an earlier one, whose result it reads, and a `supporting` step's
  // failure isn't the run's failure.
  /**
   * @param {{ dir: string, kind: string, steps: { step: string, args?: Record<string, any>, extra?: Record<string, string>, after?: string, supporting?: boolean }[],
   *   fresh?: Record<string, string>, requestedBy?: string | null }} request
   */
  start({ dir, kind, steps, fresh = {}, requestedBy }) {
    const snap = this.snapshot(dir);
    const run = {
      id: newRunId(),
      kind,
      worktree: relative(this.projectDir, dir).replaceAll("\\", "/") || ".",
      branch: snap.branch,
      head: snap.head,
      tree: snap.tree,
      dirty: snap.dirty,
      requestedBy: requestedBy ?? null,
      pid: process.pid,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      status: "running",
      /** @type {Record<string, any>[]} */
      steps: steps.map((s) => ({
        step: s.step,
        label: STEPS[s.step].label,
        args: s.args ?? {},
        key: this.keyFor(snap, s.step, s.args ?? {}, s.extra),
        status: "queued",
        freshReason: fresh[s.step] ?? null,
        ...(s.after ? { after: s.after } : {}),
        ...(s.supporting ? { supporting: true } : {}),
      })),
    };
    this.store.saveRun(run);
    const done = this.#execute(run, snap, dir)
      .catch((error) => {
        run.status = "error";
        run.error = error.message;
      })
      .then(() => {
        run.finishedAt = new Date().toISOString();
        this.store.saveRun(run);
        this.pending.delete(run.id);
        return run;
      });
    this.pending.set(run.id, done);
    return { run, done };
  }

  async #execute(run, snap, dir) {
    const requestedAt = Date.now();
    for (const [index, entry] of run.steps.entries()) {
      const usable = (result) => isFresh(result) && (!entry.freshReason || Date.parse(result.finishedAt) >= requestedAt);
      const before = entry.after ? run.steps.find((s) => s.step === entry.after) : null;
      if (before) {
        if (!["pass", "fail"].includes(before.status) || before.stale) {
          entry.status = "error";
          entry.summary = `not run, because the ${before.label} didn't finish`;
          continue;
        }
        entry.key = this.keyFor(snap, entry.step, entry.args, { before: before.fromRun });
      }
      const sameCode = () => this.codeFor(entry.step, workingTreeTree(dir)) === this.codeFor(entry.step, snap.tree);
      const found = this.store.getResult(entry.key);
      if (usable(found)) {
        this.#fill(entry, found, true);
        this.store.saveRun(run);
        continue;
      }
      entry.status = "waiting";
      this.store.saveRun(run);
      const release = await this.store.lock({ runId: run.id, step: entry.step, branch: run.branch });
      try {
        const justRun = this.store.getResult(entry.key);
        if (usable(justRun)) {
          this.#fill(entry, justRun, true);
          continue;
        }
        if (!sameCode()) {
          for (const later of run.steps.slice(index)) {
            later.status = "skipped";
            later.note = "The files changed after this run was asked for, so it stopped. Ask again to test the code as it is now.";
          }
          break;
        }
        entry.status = "running";
        entry.startedAt = new Date().toISOString();
        this.store.saveRun(run);
        const result = await this.#runStep(run, snap, dir, entry, before);
        if (result.status === "error") {
          // A timeout or a check that couldn't start says nothing about the
          // code: keep it in this run only, so the next request runs it again.
        } else if (!sameCode()) {
          result.stale = true;
          result.note = "The files changed while this check ran, so it isn't recorded for either version. Ask again once the edits are done.";
        } else {
          this.store.saveResult(result);
        }
        this.#fill(entry, result, false);
      } finally {
        release();
        this.store.saveRun(run);
      }
    }
    run.status = overallStatus(run.steps);
  }

  async #runStep(run, snap, dir, entry, before) {
    const def = STEPS[entry.step];
    const logDir = this.store.logDir(run.id);
    const artifact = (name) => join(logDir, `${entry.step}.${name}`);
    const ctx = {
      dir,
      args: entry.args,
      artifact,
      before: before && { passed: before.status === "pass", log: this.store.logPath(before.fromRun, `${before.step}.log`) },
      json: (name) => {
        try {
          return JSON.parse(readFileSync(artifact(name), "utf8"));
        } catch {
          return null;
        }
      },
    };
    const outcome = await execute(def.command(ctx), {
      cwd: dir,
      logFile: this.store.logPath(run.id, `${entry.step}.log`),
      timeoutMs: def.timeoutMinutes * 60 * 1000,
    });
    let parsed;
    try {
      if (def.detail) appendFileSync(this.store.logPath(run.id, `${entry.step}.log`), `\n${def.detail(ctx)}\n`);
      parsed = def.read({ ...ctx, output: outcome.output, code: outcome.code });
    } catch (error) {
      parsed = { summary: `couldn't read the output (${error.message})`, failures: [] };
    }
    const notRun = outcome.code === NOT_RUN;
    const status = outcome.timedOut || notRun ? "error" : outcome.code === 0 ? "pass" : def.warnOnly ? "warn" : "fail";
    let failures = parsed.failures ?? [];
    if ((status === "fail" || status === "error") && !failures.length) {
      failures = [{ file: null, line: null, test: "(output)", message: tail(outcome.output, 25) }];
    }
    const ttl = ttlFor(entry.step, entry.args);
    const finished = new Date();
    return {
      key: entry.key,
      step: entry.step,
      label: def.label,
      args: entry.args,
      status,
      exitCode: outcome.code,
      seconds: outcome.seconds,
      summary: outcome.timedOut ? `stopped after ${def.timeoutMinutes} minutes` : notRun ? "not run: this computer couldn't start it" : parsed.summary,
      failures,
      runId: run.id,
      tree: snap.tree,
      branch: snap.branch,
      head: snap.head,
      finishedAt: finished.toISOString(),
      expiresAt: ttl ? new Date(finished.getTime() + ttl * 60 * 1000).toISOString() : null,
      freshReason: entry.freshReason,
      stale: false,
    };
  }

  #fill(entry, result, cached) {
    Object.assign(entry, {
      status: result.status,
      summary: result.summary,
      seconds: result.seconds,
      failures: result.failures,
      cached,
      fromRun: result.runId,
      finishedAt: result.finishedAt,
      expiresAt: result.expiresAt,
      stale: Boolean(result.stale),
      note: result.note,
    });
  }

  // Runs left "running" by a server that has since stopped.
  markInterrupted() {
    for (const run of this.store.listRuns()) {
      if (run.status === "running" && run.pid !== process.pid && !isAlive(run.pid)) {
        run.status = "interrupted";
        for (const s of run.steps) if (["queued", "waiting", "running"].includes(s.status)) s.status = "interrupted";
        this.store.saveRun(run);
      }
    }
  }
}

export function overallStatus(steps) {
  const has = (status) => steps.some((s) => s.status === status);
  if (steps.some((s) => s.stale) || has("skipped")) return "stale";
  if (steps.some((s) => s.status === "fail" && !s.supporting) || has("error") || has("interrupted")) return "failed";
  if (has("warn")) return "passed with warnings";
  return "passed";
}
