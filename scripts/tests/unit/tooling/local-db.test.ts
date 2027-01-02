// The local test database (scripts/local-db/): when it's rebuilt, whose
// settings a script gets, and what the test server thinks its result
// depends on.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { matchesAny, CHECK_MACHINERY } from "../../../gate/protected.mjs";
import { PROJECT_DIR } from "../../../gate/npm.mjs";
import { recordedRun } from "../../../gate/red-check.mjs";
import { databaseSettings } from "../../../lib/env-files.mjs";
import { lockOwner, takeLock } from "../../../lib/lock.mjs";
import { buildMark, LocalDbError, MigrationError, nextStep, startProblem } from "../../../local-db/stack.mjs";
import { DATABASE_INPUTS } from "../../../test-server/steps.mjs";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "radia-local-db-test-"));
});
afterEach(() => {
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
    const up = { running: true, healthy: true };
    expect(nextStep({ running: false, healthy: false, mark: null, wanted: "a" })).toBe("start");
    expect(nextStep({ ...up, mark: "b", wanted: "a" })).toBe("rebuild");
    expect(nextStep({ ...up, mark: null, wanted: "a" })).toBe("rebuild");
    expect(nextStep({ ...up, mark: "a", wanted: "a" })).toBeNull();
  });

  it("rebuilds one with a stopped service, even with the right migrations", () => {
    expect(nextStep({ running: true, healthy: false, mark: "a", wanted: "a" })).toBe("rebuild");
  });

  it("gives a new mark for another version of the Supabase CLI", () => {
    migration("1_a.sql", "select 1;");
    const cli = (version: string) => {
      mkdirSync(join(dir, "node_modules", "supabase"), { recursive: true });
      writeFileSync(join(dir, "node_modules", "supabase", "package.json"), JSON.stringify({ version }));
      return buildMark(dir);
    };
    expect(cli("3.4.0")).not.toBe(cli("3.8.0"));
  });

  it("tells a migration that won't apply from a computer that can't run it, and shows Postgres's error", () => {
    const progress = "Applying migration 1_a.sql...\nApplying migration 2_b.sql...\nStopping containers...";
    const broken = startProblem("start", '{"code":"MigrationApplyError","message":"ERROR: syntax error at or near (SQLSTATE 42601)"}', progress);
    expect(broken).toBeInstanceOf(MigrationError);
    expect(broken.message).toMatch(/2_b\.sql failed[^]*syntax error at or near/);
    expect(startProblem("start", "the database system is starting up (SQLSTATE 57P03)", "")).toBeInstanceOf(LocalDbError);
    const port = startProblem("start", "", "port is already allocated");
    expect(port).toBeInstanceOf(LocalDbError);
    expect(port.message).toMatch(/port is already allocated/);
  });
});

describe("which database the rules use", () => {
  const local = { RADIA_LOCAL_DB_URL: "http://127.0.0.1:55421", RADIA_LOCAL_DB_PUBLISHABLE_KEY: "p", RADIA_LOCAL_DB_SECRET_KEY: "s" };
  const settings = (vars: Record<string, string>): Record<string, string | undefined> => databaseSettings({ vars, projectDir: dir }) ?? {};
  const envFile = (name: string, url: string) =>
    writeFileSync(join(dir, name), `NEXT_PUBLIC_SUPABASE_URL=${url}\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=p\nSUPABASE_SECRET_KEY=s\n`);

  it("uses exactly the one it's told, whatever else is set", () => {
    envFile(".env.development.local", "https://test.example");
    envFile(".env.local", "https://live.example");
    expect(settings({ ...local, RADIA_DB_TARGET: "local" }).NEXT_PUBLIC_SUPABASE_URL).toBe("http://127.0.0.1:55421");
    expect(settings({ ...local, RADIA_DB_TARGET: "shared" }).NEXT_PUBLIC_SUPABASE_URL).toBe("https://test.example");
    expect(settings({ ...local, RADIA_DB_TARGET: "live" }).NEXT_PUBLIC_SUPABASE_URL).toBe("https://live.example");
  });

  it("stops when it isn't told", () => {
    envFile(".env.development.local", "https://test.example");
    expect(() => settings({})).toThrow(/npm run test:db/);
    expect(() => settings({ ...local })).toThrow(/npm run test:db/);
    expect(() => settings({ RADIA_DB_TARGET: "LIVE" })).toThrow(/npm run test:db/);
  });

  it("refuses a local address that isn't on this computer", () => {
    for (const url of ["https://abc.supabase.co", "http://127.0.0.1.example.com", "nonsense", ""]) {
      expect(() => settings({ ...local, RADIA_DB_TARGET: "local", RADIA_LOCAL_DB_URL: url })).toThrow(/on this computer/);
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

it("gives the red check the run the test server made, and stops if its log has gone", () => {
  const log = join(dir, "db.log");
  writeFileSync(log, "  FAIL  not built yet\n");
  expect(recordedRun(JSON.stringify({ passed: false, log }))).toEqual({ code: 1, output: "  FAIL  not built yet\n" });
  expect(recordedRun(JSON.stringify({ passed: true, log: join(dir, "gone.log") }))).toMatchObject({ code: 75 });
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
