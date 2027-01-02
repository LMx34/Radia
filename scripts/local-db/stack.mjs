// The local test database: Supabase's own services (Postgres, login, the
// Data API and storage) in Docker on this computer, with this branch's
// migrations. `npm run test:db` runs against it, so it needs no internet,
// has no login limit, and nobody else's run can get in the way.
//
// - Its settings are config.json here, not supabase/config.jsonc: that file
//   is for the hosted projects, and raised limits must never be pushed there.
//   The CLI needs a project folder, so one is made in .local-db/ (git-ignored).
// - New tables get no Data API access by default, as on the test project, so
//   a migration that forgets a grant fails here too.
// - There's one database per computer, shared by every worktree. It carries a
//   mark of the migrations it was built from, so a run with different ones
//   rebuilds it first. A run that was stopped part-way leaves it marked as
//   unfinished, and the next one rebuilds it too.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { takeLock } from "../lib/lock.mjs";

const PROJECT_DIR = fileURLToPath(new URL("../..", import.meta.url));
const CONFIG = fileURLToPath(new URL("./config.json", import.meta.url));
const { project_id: PROJECT_ID } = JSON.parse(readFileSync(CONFIG, "utf8"));
const container = (service) => `supabase_${service}_${PROJECT_ID}`;
const DATABASE_CONTAINER = container("db");
const SERVICES = ["db", "auth", "rest", "storage", "kong"];
const UNFINISHED = "radia-run-unfinished";
// What the database rules don't use, left out so it starts faster and lighter.
const LEFT_OUT = "studio,realtime,logflare,vector,edge-runtime,imgproxy,mailpit,postgres-meta,supavisor";

// A problem with this computer's set-up, not with the code being tested.
export class LocalDbError extends Error {}
// A migration that won't apply, which is a problem with the code.
export class MigrationError extends Error {}

// Names what a database is built from: the migrations, the settings, and the
// version of the Supabase CLI (which decides the services' versions).
/** @param {string} [projectDir] @param {string} [configFile] */
export function buildMark(projectDir = PROJECT_DIR, configFile = CONFIG) {
  const hash = createHash("sha256");
  // Line endings differ between a Windows and a Mac checkout of the same file.
  const add = (name, file) => hash.update(`${name}\0${readFileSync(file, "utf8").replaceAll("\r\n", "\n")}\0`);
  add("config", configFile);
  const cli = join(projectDir, "node_modules", "supabase", "package.json");
  hash.update(`${existsSync(cli) ? JSON.parse(readFileSync(cli, "utf8")).version : "no CLI"}\0${LEFT_OUT}\0`);
  const folder = join(projectDir, "supabase", "migrations");
  for (const name of readdirSync(folder).filter((f) => f.endsWith(".sql")).sort()) add(name, join(folder, name));
  return `radia-built-from:${hash.digest("hex").slice(0, 24)}`;
}

// What has to happen before a run: "start", "rebuild" or nothing.
/** @param {{ running: boolean, healthy: boolean, mark: string | null, wanted: string }} state */
export function nextStep({ running, healthy, mark, wanted }) {
  if (!running) return "start";
  if (!healthy) return "rebuild";
  return mark === wanted ? null : "rebuild";
}

const run = (file, args) => spawnSync(file, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, windowsHide: true });

function supabase(projectDir, args) {
  const cli = join(projectDir, "node_modules", "supabase", "dist", "supabase.js");
  if (!existsSync(cli)) throw new LocalDbError("The Supabase CLI isn't installed here. Run `npm ci` first.");
  const result = run(process.execPath, [cli, ...args, "--workdir", join(projectDir, ".local-db")]);
  if (result.status !== 0) throw startProblem(args[0], result.stdout ?? "", result.stderr ?? "");
  return result.stdout;
}

// The CLI puts its error on stdout and its progress on stderr. Postgres's own
// errors carry a SQLSTATE code: those come from a migration.
export function startProblem(command, stdout, stderr) {
  const last = (text, count) => text.trim().split(/\r?\n/).slice(-count).join("\n");
  const error = last(stdout, 20) || last(stderr, 20);
  if (!/SQLSTATE/.test(`${stdout}\n${stderr}`)) return new LocalDbError(`\`supabase ${command}\` failed:\n${error}`);
  const migration = [...stderr.matchAll(/Applying migration (\S+?)\.\.\./g)].at(-1)?.[1];
  const detail = /SQLSTATE/.test(error) ? error : stderr.split(/\r?\n/).filter((l) => /SQLSTATE|ERROR/.test(l)).join("\n");
  return new MigrationError(`The migrations don't apply${migration ? `: ${migration} failed` : ""}.\n${detail}`);
}

const sql = (statement) => run("docker", ["exec", DATABASE_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-tAc", statement]);

// The mark is a comment on the database itself, so it can't outlive it.
export function setMark(mark) {
  const result = sql(`comment on database postgres is '${mark}'`);
  if (result.status !== 0) throw new LocalDbError(`Couldn't mark the local database: ${(result.stderr ?? "").trim()}`);
}
const readMark = () => sql("select shobj_description(oid, 'pg_database') from pg_database where datname = 'postgres'").stdout?.trim() || null;

// Are all the services up? A stopped one makes every check fail oddly.
export const isHealthy = () =>
  SERVICES.every((service) => {
    const state = run("docker", ["inspect", "-f", "{{.State.Running}} {{if .State.Health}}{{.State.Health.Status}}{{end}}", container(service)]);
    return state.status === 0 && /^true/.test(state.stdout) && !/unhealthy/.test(state.stdout);
  });

const isRunning = () => run("docker", ["inspect", "-f", "{{.State.Running}}", DATABASE_CONTAINER]).stdout?.trim() === "true";

function checkDocker() {
  if (run("docker", ["info", "--format", "{{.ServerVersion}}"]).status === 0) return;
  throw new LocalDbError(
    "Docker isn't running on this computer, and the local test database needs it.\n" +
      "Start Docker Desktop and try again, or use the shared test project instead:\n" +
      '  npm run test:db -- --shared     (Claude: run_checks with steps ["db-shared"])',
  );
}

// The folder the CLI works in, with this checkout's migrations.
function writeProject(projectDir) {
  const folder = join(projectDir, ".local-db", "supabase");
  rmSync(join(folder, "migrations"), { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  cpSync(CONFIG, join(folder, "config.jsonc"));
  cpSync(join(projectDir, "supabase", "migrations"), join(folder, "migrations"), { recursive: true });
}

const discard = (projectDir) => supabase(projectDir, ["stop", "--no-backup"]);

/** @param {(line: string) => void} log */
export const lockLocalDb = (log) =>
  takeLock(join(tmpdir(), "radia-local-db", "lock"), {}, {
    onWait: (holder) => log(`Waiting for another run on the local test database to finish (process ${holder?.pid ?? "unknown"})…`),
  });

// Makes sure the local database is up, with exactly this checkout's
// migrations. Returns the settings to reach it, and the mark to put back once
// a run has finished with it. Call it while holding the lock.
/** @param {{ projectDir?: string, log?: (line: string) => void, rebuild?: boolean }} [options] */
export function prepareLocalDb({ projectDir = PROJECT_DIR, log = console.log, rebuild = false } = {}) {
  checkDocker();
  const wanted = buildMark(projectDir);
  const running = isRunning();
  const step = nextStep({ running, healthy: running && isHealthy(), mark: running && !rebuild ? readMark() : null, wanted });
  writeProject(projectDir);
  if (step) {
    const started = Date.now();
    log(
      step === "start"
        ? "Starting the local test database (the first time downloads a few GB)…"
        : "Rebuilding the local test database from this branch's migrations…",
    );
    // Starting afresh also clears away a stack that stopped half-way.
    discard(projectDir);
    supabase(projectDir, ["start", "-x", LEFT_OUT]);
    log(`Ready in ${Math.round((Date.now() - started) / 1000)}s.`);
  }
  const status = JSON.parse(supabase(projectDir, ["status", "-o", "json"]));
  if (!status.API_URL || !status.PUBLISHABLE_KEY || !status.SECRET_KEY) {
    throw new LocalDbError("the local database started, but gave no keys. Try `npm run db:local -- rebuild`.");
  }
  setMark(UNFINISHED);
  return { mark: wanted, env: { url: status.API_URL, publishableKey: status.PUBLISHABLE_KEY, secretKey: status.SECRET_KEY } };
}

export function stopLocalDb({ projectDir = PROJECT_DIR } = {}) {
  checkDocker();
  writeProject(projectDir);
  discard(projectDir);
}

export function localDbStatus({ projectDir = PROJECT_DIR } = {}) {
  checkDocker();
  if (!isRunning()) return "stopped";
  return isHealthy() && readMark() === buildMark(projectDir) ? "running, with this branch's migrations" : "running, but the next run will rebuild it";
}
