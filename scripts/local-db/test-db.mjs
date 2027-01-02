// `npm run test:db`: the database rules (scripts/tests/database/rules.mjs).
//
//   npm run test:db               on this computer's own database, in Docker
//   npm run test:db -- --shared   on the shared test project (once before
//                                 merging a migration, or without Docker)
//   npm run test:db -- --live     on the live project (co-owners only)
//
// It never switches from one to another by itself: it tells the rules which
// one to use, and they refuse to run without being told. If this computer
// can't run the local database, it stops with exit code 75, which the test
// server takes as "not run". A migration that won't apply is a failure.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isHealthy, LocalDbError, lockLocalDb, MigrationError, prepareLocalDb, setMark } from "./stack.mjs";

const NOT_RUN = 75;
const PROJECT_DIR = fileURLToPath(new URL("../..", import.meta.url));
const args = process.argv.slice(2);

/** @param {"local" | "shared" | "live"} target @param {Record<string, string>} [local] @returns {Promise<{ code: number | null, signal: string | null }>} */
function runRules(target, local = {}) {
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (/^RADIA_(LOCAL_DB_|DB_TARGET$)/i.test(name)) delete env[name];
  return new Promise((done) => {
    const child = spawn(
      process.execPath,
      ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/tests/database/rules.mjs"],
      { cwd: PROJECT_DIR, stdio: "inherit", env: { ...env, ...local, RADIA_DB_TARGET: target } },
    );
    child.on("error", () => done({ code: 1, signal: null }));
    child.on("close", (code, signal) => done({ code, signal }));
  });
}

async function runLocally() {
  const release = await lockLocalDb(console.log);
  try {
    const { mark, env } = prepareLocalDb();
    const { code, signal } = await runRules("local", {
      RADIA_LOCAL_DB_URL: env.url,
      RADIA_LOCAL_DB_PUBLISHABLE_KEY: env.publishableKey,
      RADIA_LOCAL_DB_SECRET_KEY: env.secretKey,
    });
    // Left marked as unfinished, so the next run rebuilds, when it was stopped
    // part-way or one of the database's services stopped during it.
    if (signal) return 1;
    if (!isHealthy()) throw new LocalDbError("one of the local database's services stopped during the run. The next run rebuilds it.");
    setMark(mark);
    return code ?? 1;
  } catch (error) {
    if (error instanceof MigrationError) {
      console.error(error.message);
      return 1;
    }
    if (!(error instanceof LocalDbError)) throw error;
    console.error(`Not run: ${error.message}`);
    return NOT_RUN;
  } finally {
    release();
  }
}

const unknown = args.filter((a) => !["--live", "--shared"].includes(a));
if (unknown.length || args.length > 1) {
  console.error("Usage: npm run test:db [-- --shared | --live]");
  process.exitCode = 2;
} else if (args.length) {
  process.exitCode = (await runRules(args[0] === "--live" ? "live" : "shared")).code ?? 1;
} else {
  process.exitCode = await runLocally();
}
