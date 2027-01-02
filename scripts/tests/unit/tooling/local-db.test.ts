// The local test database (scripts/local-db/): when it's rebuilt, whose
// settings a script gets, and what the test server thinks its result
// depends on.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { matchesAny, CHECK_MACHINERY } from "../../../gate/protected.mjs";
import { PROJECT_DIR } from "../../../gate/npm.mjs";
import { recordedRun } from "../../../gate/red-check.mjs";
import { localSettings, scriptSettings } from "../../../lib/env-files.mjs";
import { lockOwner, takeLock } from "../../../lib/lock.mjs";
import { buildMark, nextStep } from "../../../local-db/stack.mjs";
import { DATABASE_INPUTS } from "../../../test-server/steps.mjs";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "radia-local-db-test-"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("when the database is rebuilt", () => {
  const migration = (name: string, text: string) => {
    mkdirSync(join(dir, "supabase", "migrations"), { recursive: true });
    writeFileSync(join(dir, "supabase", "migrations", name), text);
  };

  it("marks it with its migrations, whatever their line endings", () => {
    migration("1_a.sql", "select 1;\nselect 2;\n");
    const mark = buildMark(dir);
    migration("1_a.sql", "select 1;\r\nselect 2;\r\n");
    expect(buildMark(dir)).toBe(mark);
    migration("1_a.sql", "select 3;\n");
    expect(buildMark(dir)).not.toBe(mark);
  });

  it("gives a new mark for an added migration or different settings", () => {
    migration("1_a.sql", "select 1;");
    const mark = buildMark(dir);
    writeFileSync(join(dir, "config.json"), "{}");
    expect(buildMark(dir, join(dir, "config.json"))).not.toBe(mark);
    migration("2_b.sql", "select 2;");
    expect(buildMark(dir)).not.toBe(mark);
  });

  it("starts a stopped one, rebuilds one with other migrations or an unfinished run, and keeps a matching one", () => {
    expect(nextStep({ running: false, mark: null, wanted: "a" })).toBe("start");
    expect(nextStep({ running: true, mark: "b", wanted: "a" })).toBe("rebuild");
    expect(nextStep({ running: true, mark: null, wanted: "a" })).toBe("rebuild");
    expect(nextStep({ running: true, mark: "a", wanted: "a" })).toBeNull();
  });
});

describe("whose settings a script gets", () => {
  const local = { RADIA_LOCAL_DB_URL: "http://127.0.0.1:55421", RADIA_LOCAL_DB_PUBLISHABLE_KEY: "p", RADIA_LOCAL_DB_SECRET_KEY: "s" };

  it("uses the local database's when test:db gives them", () => {
    for (const [name, value] of Object.entries(local)) vi.stubEnv(name, value);
    expect(scriptSettings({ projectDir: dir })).toEqual({
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:55421",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "p",
      SUPABASE_SECRET_KEY: "s",
    });
  });

  it("never uses them with --live", () => {
    for (const [name, value] of Object.entries(local)) vi.stubEnv(name, value);
    writeFileSync(join(dir, ".env.local"), "NEXT_PUBLIC_SUPABASE_URL=https://live.example\n");
    expect(scriptSettings({ live: true, projectDir: dir })).toEqual({ NEXT_PUBLIC_SUPABASE_URL: "https://live.example" });
  });

  it("refuses an address that isn't on this computer", () => {
    expect(localSettings({})).toBeNull();
    for (const url of ["https://abc.supabase.co", "http://127.0.0.1.example.com", "nonsense"]) {
      expect(() => localSettings({ ...local, RADIA_LOCAL_DB_URL: url })).toThrow(/on this computer/);
    }
  });
});

describe("what a database result depends on", () => {
  it("covers every file of ours the database rules load", () => {
    const script = "scripts/tests/database/rules.mjs";
    const source = readFileSync(join(PROJECT_DIR, script), "utf8");
    const relative = [...source.matchAll(/from "(\.[^"]+)"/g)].map((m) => posix.join(posix.dirname(script), m[1]));
    const loaded = [...source.matchAll(/\$\{projectDir\}([^`]+)`/g)].map((m) => m[1]);
    expect(relative.length).toBeGreaterThan(0);
    expect(loaded.length).toBeGreaterThan(0);
    expect([...relative, ...loaded].filter((path) => !matchesAny(path, DATABASE_INPUTS))).toEqual([]);
  });

  it("keeps the local database's own code out of a locked branch's reach", () => {
    expect(matchesAny("scripts/local-db/config.json", CHECK_MACHINERY)).toBe(true);
    expect(matchesAny("scripts/lib/env-files.mjs", CHECK_MACHINERY)).toBe(true);
  });
});

it("gives the red check the run the test server made, unless its log has gone", () => {
  const log = join(dir, "db.log");
  writeFileSync(log, "  FAIL  not built yet\n");
  expect(recordedRun(JSON.stringify({ passed: false, log }))).toEqual({ code: 1, output: "  FAIL  not built yet\n" });
  expect(recordedRun(JSON.stringify({ passed: true, log: join(dir, "gone.log") }))).toBeNull();
  expect(recordedRun(undefined)).toBeNull();
});

it("lets one run at a time use the lock, and says who has it", async () => {
  const lock = join(dir, "locks", "one");
  const release = await takeLock(lock, { runId: "first" });
  const order: string[] = [];
  const second = takeLock(lock, { runId: "second" }, { pollMs: 5, onWait: (holder) => order.push(`waiting for ${holder.runId}`) }).then((done) => {
    order.push("second has it");
    done();
  });
  await new Promise((r) => setTimeout(r, 30));
  order.push("first lets go");
  release();
  await second;
  expect(order).toEqual(["waiting for first", "first lets go", "second has it"]);
  expect(lockOwner(lock)).toBeNull();
});
