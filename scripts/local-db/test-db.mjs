// `npm run test:db`: the database rules (scripts/tests/database/rules.mjs).
//
//   npm run test:db               on this computer's own database, in Docker
//   npm run test:db -- --shared   on the shared test project (once before
//                                 merging a migration, or without Docker)
//   npm run test:db -- --live     on the live project (co-owners only)
//
// It never switches from one to another by itself. If the local database
// can't start, it stops with exit code 75, which the test server takes as
// "not run" rather than as a failure of the code.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { LocalDbError, lockLocalDb, prepareLocalDb, setMark } from "./stack.mjs";

const NOT_RUN = 75;
const PROJECT_DIR = fileURLToPath(new URL("../..", import.meta.url));
const args = process.argv.slice(2);

/** @param {Record<string, string>} [env] @returns {Promise<{ code: number | null, signal: string | null }>} */
function runRules(env = {}) {
  return new Promise((done) => {
    const child = spawn(
      process.execPath,
      ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/tests/database/rules.mjs", ...args.filter((a) => a !== "--shared")],
      { cwd: PROJECT_DIR, stdio: "inherit", env: { ...process.env, ...env } },
    );
    child.on("error", () => done({ code: 1, signal: null }));
    child.on("close", (code, signal) => done({ code, signal }));
  });
}

async function runLocally() {
  const release = await lockLocalDb(console.log);
  try {
    const { mark, env } = prepareLocalDb();
    console.log("On the local test database (Docker).");
    const { code, signal } = await runRules({
      RADIA_LOCAL_DB_URL: env.url,
      RADIA_LOCAL_DB_PUBLISHABLE_KEY: env.publishableKey,
      RADIA_LOCAL_DB_SECRET_KEY: env.secretKey,
    });
    // Left marked as unfinished when it was stopped part-way, so the next run rebuilds.
    if (!signal) setMark(mark);
    return code ?? 1;
  } catch (error) {
    if (!(error instanceof LocalDbError)) throw error;
    console.error(`Not run: ${error.message}`);
    return NOT_RUN;
  } finally {
    release();
  }
}

const elsewhere = args.includes("--live") || args.includes("--shared");
process.exitCode = elsewhere ? ((await runRules()).code ?? 1) : await runLocally();
