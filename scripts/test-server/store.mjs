// Where the test server keeps what it has run, in .test-runs/ at the repo
// root (git-ignored, and the test-lock hook refuses edits to it, so a
// result there was written by the server, not typed in by an agent):
//
//   results/<key>.json           one check's result for one fingerprint (the cache)
//   runs/<run id>.json           one request: which checks, run or reused
//   logs/<run id>/<step>.log     a check's full output (plus its JSON reports)
//   code/<tree>.json, .patch     a fingerprint: where it came from, and its diff from main
//   lock/                        held while a check runs (one at a time per computer)
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const KEEP_DAYS = 30;
const MAX_RUNS = 400;

// The cache key of one check on one piece of code. `extra` holds whatever
// else the check depends on (see `extraKey` in steps.mjs).
/** @param {{ step: string, args?: Record<string, any>, tree: string, env: string, node: string, extra?: string[] }} parts */
export function cacheKey({ step, args = {}, tree, env, node, extra = [] }) {
  const normalised = JSON.stringify({ step, args: sortArgs(args), tree, env, node: nodeMinor(node), extra });
  return createHash("sha256").update(normalised).digest("hex").slice(0, 32);
}

const nodeMinor = (version) => String(version ?? "").split(".").slice(0, 2).join(".");

function sortArgs(args) {
  const out = {};
  for (const key of Object.keys(args).sort()) {
    const value = args[key];
    if (value === undefined || (Array.isArray(value) && !value.length)) continue;
    out[key] = Array.isArray(value) && key === "files" ? [...value].map((f) => f.replaceAll("\\", "/")).sort() : value;
  }
  return out;
}

// Is a stored result still good at `now`?
/** @param {{ expiresAt?: string | null, stale?: boolean } | null} result @param {number} [now] */
export function isFresh(result, now = Date.now()) {
  if (!result || result.stale) return false;
  return !result.expiresAt || Date.parse(result.expiresAt) > now;
}

export function newRunId(now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  return `${stamp}-${randomBytes(2).toString("hex")}`;
}

export class Store {
  constructor(root) {
    this.root = root;
    for (const folder of ["results", "runs", "logs", "code", "tmp"]) mkdirSync(join(root, folder), { recursive: true });
  }

  #path = (...parts) => join(this.root, ...parts);

  #write(path, data) {
    const tmp = this.#path("tmp", `${randomBytes(6).toString("hex")}.tmp`);
    writeFileSync(tmp, typeof data === "string" ? data : JSON.stringify(data, null, 2));
    renameSync(tmp, path);
  }

  #read(path) {
    try {
      return JSON.parse(readFileSync(path, "utf8"));
    } catch {
      return null;
    }
  }

  // Results
  getResult = (key) => this.#read(this.#path("results", `${key}.json`));
  saveResult = (result) => this.#write(this.#path("results", `${result.key}.json`), result);

  // Runs
  getRun = (id) => (/^[\w-]+$/.test(id) ? this.#read(this.#path("runs", `${id}.json`)) : null);
  saveRun = (run) => this.#write(this.#path("runs", `${run.id}.json`), run);
  listRuns() {
    return readdirSync(this.#path("runs"))
      .filter((f) => f.endsWith(".json"))
      .sort()
      .reverse()
      .map((f) => this.#read(this.#path("runs", f)))
      .filter(Boolean);
  }

  // Logs
  logDir(runId) {
    const dir = this.#path("logs", runId);
    mkdirSync(dir, { recursive: true });
    return dir;
  }
  logPath = (runId, name) => this.#path("logs", runId, name);
  readLog(runId, name) {
    const path = this.logPath(runId, name);
    return existsSync(path) ? readFileSync(path, "utf8") : null;
  }

  // Code (fingerprints)
  getCode = (tree) => (/^[0-9a-f]+$/.test(tree) ? this.#read(this.#path("code", `${tree}.json`)) : null);
  saveCode(code, patch) {
    this.#write(this.#path("code", `${code.tree}.json`), code);
    if (patch !== undefined) this.#write(this.#path("code", `${code.tree}.patch`), patch);
  }
  readPatch(tree) {
    const path = this.#path("code", `${tree}.patch`);
    return /^[0-9a-f]+$/.test(tree) && existsSync(path) ? readFileSync(path, "utf8") : null;
  }

  // Forget runs older than KEEP_DAYS (and beyond MAX_RUNS), their logs, and
  // results nobody has produced or reused since.
  prune(now = Date.now()) {
    const cutoff = now - KEEP_DAYS * 24 * 60 * 60 * 1000;
    const runs = readdirSync(this.#path("runs")).filter((f) => f.endsWith(".json")).sort().reverse();
    runs.forEach((file, i) => {
      const path = this.#path("runs", file);
      if (i >= MAX_RUNS || statSync(path).mtimeMs < cutoff) {
        rmSync(path, { force: true });
        rmSync(this.#path("logs", file.replace(/\.json$/, "")), { recursive: true, force: true });
      }
    });
    for (const folder of ["results", "code", "tmp"]) {
      for (const file of readdirSync(this.#path(folder))) {
        const path = this.#path(folder, file);
        if (statSync(path).mtimeMs < cutoff) rmSync(path, { force: true });
      }
    }
  }

  // Held while a check runs. Only one check runs at a time on this
  // computer: they share .next/, the test database and the CPU, and a
  // second request for the same check then finds the first one's result.
  async lock(owner, { pollMs = 500, signal } = {}) {
    const dir = this.#path("lock");
    for (;;) {
      try {
        mkdirSync(dir);
        writeFileSync(join(dir, "owner.json"), JSON.stringify({ ...owner, pid: process.pid, since: new Date().toISOString() }));
        return () => rmSync(dir, { recursive: true, force: true });
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        if (this.#lockIsAbandoned(dir)) rmSync(dir, { recursive: true, force: true });
        else await new Promise((r) => setTimeout(r, pollMs));
        if (signal?.aborted) throw new Error("Stopped waiting for the lock.");
      }
    }
  }

  lockHolder() {
    return this.#read(join(this.#path("lock"), "owner.json"));
  }

  #lockIsAbandoned(dir) {
    const owner = this.#read(join(dir, "owner.json"));
    if (!owner) {
      // Being written right now, or left half-made: give it a few seconds.
      try {
        return Date.now() - statSync(dir).mtimeMs > 10_000;
      } catch {
        return false;
      }
    }
    return !isAlive(owner.pid);
  }
}

export function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}
