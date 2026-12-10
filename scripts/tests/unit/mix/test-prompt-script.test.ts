// The Midweek Mix test-prompt script run for real
// (scripts/setup/mix-test-prompt.mjs), in a temporary copy of the project whose
// .env files are made up. Both of its Supabase projects, "test" and "live", are
// stand-ins on this computer that keep what they're sent, so nothing reaches
// the internet or a real project.
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PROJECT = fileURLToPath(new URL("../../../../", import.meta.url));
const SCRIPT = "scripts/setup/mix-test-prompt.mjs";
const MINUTE = 60 * 1000;

type Row = { opens_on: string; prompt: string; opens_at: string; closes_at: string };

// A stand-in for a Supabase project with only a mix_prompts table: it lists
// the prompts it has, and adds new ones (one per date).
class StandIn {
  requests = 0;
  added: Row[] = [];
  existing: Row[] = [];
  url = "";
  private server: Server = createServer((request, response) => {
    void this.reply(request).then(({ status, body }) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(body === undefined ? undefined : JSON.stringify(body));
    });
  });

  async start() {
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop() {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  private async reply(request: IncomingMessage): Promise<{ status: number; body?: unknown }> {
    this.requests += 1;
    let text = "";
    for await (const chunk of request) text += chunk;
    if (!request.url?.startsWith("/rest/v1/mix_prompts")) return { status: 404, body: { message: "Not here" } };
    const oneRow = (request.headers.accept ?? "").includes("pgrst.object");
    const answer = (status: number, rows: object[]) => ({ status, body: oneRow ? rows[0] : rows });
    if (request.method !== "POST") return answer(200, [...this.existing, ...this.added]);

    const sent = JSON.parse(text) as Row | Row[];
    const rows = Array.isArray(sent) ? sent : [sent];
    const dates = [...this.existing, ...this.added].map((row) => row.opens_on);
    if (rows.some((row) => dates.includes(row.opens_on))) {
      return { status: 409, body: { code: "23505", message: "duplicate key value violates unique constraint" } };
    }
    this.added.push(...rows);
    const saved = rows.map((row, index) => ({ id: `00000000-0000-4000-8000-00000000000${index}`, ...row }));
    return (request.headers.prefer ?? "").includes("return=representation") ? answer(201, saved) : { status: 201 };
  }
}

// Each run starts Node, which can be slow on a busy computer.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let copy = "";
let test: StandIn;
let live: StandIn;

const settings = (project: StandIn, name: string) =>
  [
    `NEXT_PUBLIC_SUPABASE_URL=${project.url}`,
    `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=made-up-${name}-publishable-key`,
    `SUPABASE_SECRET_KEY=made-up-${name}-secret-key`,
    "",
  ].join("\n");

beforeEach(async () => {
  test = new StandIn();
  live = new StandIn();
  await Promise.all([test.start(), live.start()]);
  // The real path, as the script may compare its own address with the one it
  // was started with.
  copy = realpathSync.native(mkdtempSync(join(tmpdir(), "radia-mix-script-")));
  mkdirSync(join(copy, "scripts"));
  for (const folder of ["scripts/setup", "scripts/lib"]) cpSync(join(PROJECT, folder), join(copy, folder), { recursive: true });
  for (const folder of ["node_modules", "src"]) symlinkSync(join(PROJECT, folder), join(copy, folder), "junction");
  cpSync(join(PROJECT, "package.json"), join(copy, "package.json"));
  writeFileSync(join(copy, ".env.development.local"), settings(test, "test"));
  writeFileSync(join(copy, ".env.local"), settings(live, "live"));
});

afterEach(async () => {
  await Promise.all([test.stop(), live.stop()]);
  // The links go first, so only the copy is ever deleted.
  for (const folder of ["node_modules", "src"]) rmSync(join(copy, folder), { force: true });
  rmSync(copy, { recursive: true, force: true });
});

// Runs the copy of the script and returns everything it printed.
async function runScript(...args: string[]): Promise<string> {
  // Only what Node itself needs: none of this computer's own settings.
  const env = Object.fromEntries(
    ["PATH", "Path", "SystemRoot", "TEMP", "TMP", "TMPDIR", "HOME"].flatMap((name) =>
      process.env[name] === undefined ? [] : [[name, process.env[name]]],
    ),
  );
  const child = spawn(process.execPath, ["--no-warnings", join(copy, SCRIPT), ...args], {
    cwd: copy,
    env: env as NodeJS.ProcessEnv,
  });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  await new Promise((resolve, reject) => child.on("close", resolve).on("error", reject));
  return output;
}

// How long after `start` the only added prompt opens, and how long it's open.
const opensAfter = (start: number) => Date.parse(test.added[0]?.opens_at ?? "") - start;
const openFor = () => Date.parse(test.added[0]?.closes_at ?? "") - Date.parse(test.added[0]?.opens_at ?? "");

describe("npm run mix:test-prompt", () => {
  it("is the script in scripts/setup, with nothing that points it at live", () => {
    const { scripts } = JSON.parse(readFileSync(join(PROJECT, "package.json"), "utf8")) as { scripts: Record<string, string> };
    expect(scripts["mix:test-prompt"]).toEqual(expect.stringContaining(SCRIPT));
    expect(scripts["mix:test-prompt"]).not.toContain("--live");
  });

  it("adds one prompt to the test project, open now and for 10 minutes, and says when it closes", async () => {
    const start = Date.now();
    const output = await runScript();
    const end = Date.now();
    expect(test.added).toHaveLength(1);
    expect(opensAfter(start)).toBeGreaterThanOrEqual(0);
    expect(opensAfter(end)).toBeLessThanOrEqual(0);
    expect(openFor()).toBe(10 * MINUTE);
    expect(output).toMatch(/\b(clos\w*|until)\b/i);
    expect(live.requests).toBe(0);
  });

  it("follows --minutes, --opens-in and --prompt", async () => {
    const start = Date.now();
    await runScript("--minutes", "3", "--opens-in", "2", "--prompt", "A song for driving home at 2am");
    const end = Date.now();
    expect(test.added.map((row) => row.prompt)).toEqual(["A song for driving home at 2am"]);
    expect(opensAfter(start)).toBeGreaterThanOrEqual(2 * MINUTE);
    expect(opensAfter(end)).toBeLessThanOrEqual(2 * MINUTE);
    expect(openFor()).toBe(3 * MINUTE);
  });

  it("files it under a date no other prompt has", async () => {
    const used = ["2026-11-24", "2026-11-17", "2026-12-15"];
    test.existing = used.map((date) => ({ opens_on: date, prompt: "Taken", opens_at: `${date}T00:00:00Z`, closes_at: `${date}T01:00:00Z` }));
    await runScript();
    expect(test.added).toHaveLength(1);
    expect(used).not.toContain(test.added[0].opens_on);
    expect(test.added[0].opens_on < "2026-11-17").toBe(true);
  });

  it.each([
    ["--minutes", "0"],
    ["--minutes", "1441"],
    ["--minutes", "2.5"],
    ["--minutes", "soon"],
    ["--opens-in", "1441"],
    ["--opens-in", "0.5"],
    ["--opens-in", "soon"],
  ])("refuses %s %s with a clear message, and adds nothing", async (option, value) => {
    const output = await runScript(option, value);
    expect(output).toMatch(/\S/);
    expect(output).not.toMatch(/^\s+at .+:\d+:\d+\)?$/m); // a crash's stack trace isn't a clear message
    expect(test.added).toEqual([]);
  });
});

describe("npm run mix:test-prompt never reaches the live project", () => {
  it("refuses --live, saying so, before connecting to anything", async () => {
    const output = await runScript("--live");
    expect(output).toMatch(/\S/);
    expect([test.requests, live.requests]).toEqual([0, 0]);
  });

  it("refuses when the test settings are missing, before connecting to anything", async () => {
    rmSync(join(copy, ".env.development.local"));
    const output = await runScript();
    expect(output).toMatch(/\S/);
    expect([test.requests, live.requests]).toEqual([0, 0]);
  });

  it("refuses when the test settings point at the live project, before connecting to anything", async () => {
    writeFileSync(join(copy, ".env.development.local"), settings(live, "test"));
    const output = await runScript();
    expect(output).toMatch(/\S/);
    expect([test.requests, live.requests]).toEqual([0, 0]);
  });

  it("doesn't run when it's only imported", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.resetModules();
    const script = await import("../../../setup/mix-test-prompt.mjs");
    expect(script.whyNotTestOnly(["--live"], copy)).toEqual(expect.stringMatching(/\S/));
    for (const call of [fetched, exit, log, error]) expect(call).not.toHaveBeenCalled();
  });
});
