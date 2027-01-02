// A lock other processes on this computer can see: a folder (making one
// either works or fails, never half), with a note of who holds it. A lock
// whose holder has stopped is released by itself. Used by the test server
// (one check at a time) and the local test database (one run at a time).
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

// Waits for the lock, then returns the function that releases it. `onWait`
// is called once, with the holder, if someone else has it.
/** @param {string} dir @param {Record<string, any>} owner @param {{ pollMs?: number, signal?: AbortSignal, onWait?: (holder: any) => void }} [options] */
export async function takeLock(dir, owner, { pollMs = 500, signal, onWait } = {}) {
  mkdirSync(dirname(dir), { recursive: true });
  let told = false;
  for (;;) {
    try {
      mkdirSync(dir);
      writeFileSync(join(dir, "owner.json"), JSON.stringify({ ...owner, pid: process.pid, since: new Date().toISOString() }));
      return () => rmSync(dir, { recursive: true, force: true });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      if (isAbandoned(dir)) rmSync(dir, { recursive: true, force: true });
      else {
        if (!told) onWait?.(lockOwner(dir));
        told = true;
        await new Promise((r) => setTimeout(r, pollMs));
      }
      if (signal?.aborted) throw new Error("Stopped waiting for the lock.");
    }
  }
}

export function lockOwner(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, "owner.json"), "utf8"));
  } catch {
    return null;
  }
}

function isAbandoned(dir) {
  const owner = lockOwner(dir);
  if (owner) return !isAlive(owner.pid);
  // Being written right now, or left half-made: give it a few seconds.
  try {
    return Date.now() - statSync(dir).mtimeMs > 10_000;
  } catch {
    return false;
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
