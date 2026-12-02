// `npm run db:schema`: writes supabase/schema.sql, one readable copy of the
// test project's current `public` schema (tables, row-level security,
// policies and functions; no rows). Run it after applying a migration.
//
// It only ever reads the test project: the project comes from
// `.env.development.local`, and testSettings() stops if that points at the
// live one. Needs Docker running (the CLI runs pg_dump in a container) and a
// logged-in Supabase CLI (`npx supabase login`, once per computer).
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { testSettings } from "../lib/env-files.mjs";

const PROJECT_DIR = fileURLToPath(new URL("../..", import.meta.url));
const OUTPUT = "supabase/schema.sql";

const { NEXT_PUBLIC_SUPABASE_URL: url } = testSettings();
const ref = new URL(url).hostname.split(".")[0];
if (!/^[a-z0-9]{20}$/.test(ref)) {
  console.error(`Stopped: couldn't read the test project's ref from NEXT_PUBLIC_SUPABASE_URL.`);
  process.exit(1);
}

console.log(`Dumping the test project's public schema to ${OUTPUT}…`);
const result = spawnSync(
  "npx",
  ["supabase", "db", "dump", `--remote=${ref}`, "--schema", "public", "--file", OUTPUT],
  { cwd: PROJECT_DIR, stdio: "inherit", shell: process.platform === "win32" },
);
if (result.status !== 0) {
  console.error(
    "The dump failed. Check that Docker is running and that you've run `npx supabase login` on this computer.",
  );
  process.exit(result.status ?? 1);
}
console.log(`Wrote ${OUTPUT}.`);
