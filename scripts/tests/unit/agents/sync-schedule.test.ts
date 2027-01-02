// When the pull requests are synced by themselves: every night at 3:45am and
// on Mondays at 1:15pm, Brisbane time, by Supabase Cron, which runs in UTC
// (Brisbane is always 10 hours ahead), and that each run calls the sync's
// address with the timer's password. Read from supabase/migrations/.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const MIGRATIONS = fileURLToPath(new URL("../../../../supabase/migrations/", import.meta.url));
const migrations = readdirSync(MIGRATIONS).filter((file) => file.endsWith(".sql")).sort().map((file) => readFileSync(`${MIGRATIONS}${file}`, "utf8"));

// The migration that has the timer call the sync's address, without its comments.
const migration = (migrations.find((sql) => sql.includes("/api/agents/sync")) ?? "").replace(/^\s*--.*$/gm, "");
const jobs = [...migration.matchAll(/cron\.schedule\(\s*'[^']*'\s*,\s*'([^']*)'\s*,\s*(?:\$(\w*)\$([\s\S]*?)\$\2\$|'((?:[^']|'')*)')/g)].map(
  ([, schedule, , dollarQuoted, quoted]) => ({
    schedule: schedule.trim().replace(/\s+/g, " "),
    command: dollarQuoted ?? quoted.replaceAll("''", "'"),
  }),
);
const schedules = jobs.map((job) => job.schedule);

// The functions the migration makes, by name without the schema, with their code.
const functions = [...migration.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(?:\w+\.)?(\w+)\s*\([\s\S]*?\$(\w*)\$([\s\S]*?)\$\2\$/gi)].map(
  ([, name, , body]) => ({ name, body }),
);
// Everything a job's command runs: itself, and the migration's functions it calls.
function codeRunBy(command: string): string {
  let code = command;
  const waiting = [...functions];
  for (let next = 0; next !== -1; ) {
    next = waiting.findIndex(({ name }) => new RegExp(`\\b${name}\\s*\\(`).test(code));
    if (next !== -1) code += `;${waiting.splice(next, 1)[0].body}`;
  }
  return code;
}
// What follows "Bearer " in the Authorization header: a variable, or a query in its place.
const PASSWORD = /Authorization\W{1,12}(?:format\W+)?Bearer (?:%s)?'\s*(?:\|\||,)\s*(\w+|\()/i;
const SECRET = /radia_cron_secret|notification_keys\s*\(/;

// A day of the week's field as its days, Sunday as 0.
const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
function daysOf(field: string): number[] {
  if (field === "*") return [0, 1, 2, 3, 4, 5, 6];
  const day = (text: string) => (DAY_NAMES.includes(text.toLowerCase()) ? DAY_NAMES.indexOf(text.toLowerCase()) : Number(text));
  const days = field.split(",").flatMap((part) => {
    const [first, last = first] = part.split("-").map(day);
    return Array.from({ length: last - first + 1 }, (_, index) => (first + index) % 7);
  });
  return [...new Set(days)].sort();
}
// Every time it runs in a week, as "day hour:minute" in UTC.
const times = schedules.flatMap((schedule) => {
  const [minute, hour, , , weekday] = schedule.split(" ");
  return daysOf(weekday).map((day) => `${day} ${Number(hour)}:${minute}`);
});

it("runs every night at 3:45am and on Mondays at 1:15pm, Brisbane time, and at no other time", () => {
  const nightly = [0, 1, 2, 3, 4, 5, 6].map((day) => `${day} 17:45`);
  expect([...times].sort()).toEqual([...nightly, "1 3:15"].sort());
  for (const schedule of schedules) expect(schedule).toMatch(/^\d+ \d+ \* \* /);
});

it("calls the sync's address with the timer's password, every time it runs", () => {
  expect(jobs.length, "the jobs in the migration that names the address").toBeGreaterThan(0);
  for (const { schedule, command } of jobs) {
    const code = codeRunBy(command);
    expect(code, schedule).toMatch(/net\.http_post\s*\(/);
    expect(code, schedule).toContain("/api/agents/sync");
    expect(code, schedule).toMatch(PASSWORD);
    // The password comes from the Vault's radia_cron_secret, straight into the
    // header or through the variable the header uses.
    const password = code.match(PASSWORD)?.[1] ?? "";
    const from = code.split(";").filter((statement) => (password === "(" ? PASSWORD.test(statement) : new RegExp(`\\b${password}\\b`).test(statement)));
    expect(from.some((statement) => SECRET.test(statement)), `${schedule}: where ${password} comes from`).toBe(true);
  }
});
