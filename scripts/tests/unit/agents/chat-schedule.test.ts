// The chats' migration, read from supabase/migrations/: old chats are removed
// every night by Supabase Cron (in UTC; Brisbane is always 10 hours ahead),
// and no chat or plan is added to the reporting views. What removing them does
// is checked in scripts/tests/database/rules.mjs.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const MIGRATIONS = fileURLToPath(new URL("../../../../supabase/migrations/", import.meta.url));
const all = readdirSync(MIGRATIONS).filter((file) => file.endsWith(".sql")).sort().map((file) => readFileSync(`${MIGRATIONS}${file}`, "utf8").replace(/^\s*--.*$/gm, ""));
const TABLES = /agent_(chats|messages|plans)\b/;

it("removes old chats once a night, Brisbane time", () => {
  const jobs = [...all.join("\n").matchAll(/cron\.schedule\(\s*'[^']*'\s*,\s*'([^']*)'\s*,\s*(?:\$(\w*)\$([\s\S]*?)\$\2\$|'((?:[^']|'')*)')/g)]
    .map(([, schedule, , dollarQuoted, quoted]) => ({ schedule: schedule.trim().replace(/\s+/g, " "), command: dollarQuoted ?? quoted }))
    .filter(({ command }) => /agent_purge_chats\s*\(/.test(command));
  expect(jobs.map(({ schedule }) => schedule)).toEqual([expect.stringMatching(/^\d+ \d+ \* \* \*$/)]);
  const hour = (Number(jobs[0].schedule.split(" ")[1]) + 10) % 24;
  expect(hour >= 20 || hour < 7, `it runs at ${hour}:00 in Brisbane`).toBe(true);
});

it("adds none of the chat or plan tables to the reporting views", () => {
  const made = all.filter((sql) => TABLES.test(sql));
  expect(made.length, "a migration should make the tables").toBeGreaterThan(0);
  const views = all.flatMap((sql) => [...sql.matchAll(/create\s+(?:or\s+replace\s+)?view\s+reporting\.[\s\S]*?;/gi)].map(([view]) => view));
  expect(views.length).toBeGreaterThan(0);
  expect(views.filter((view) => TABLES.test(view))).toEqual([]);
});
