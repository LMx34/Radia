// When the weekly report is written by itself: every 10 minutes from 1:30pm
// to 3:30pm on Mondays, Brisbane time, by Supabase Cron, which runs in UTC
// (Brisbane is always 10 hours ahead), each run calling the report's address
// with the timer's password. Read from supabase/migrations/. Also that no
// report table is added to the reporting views.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const MIGRATIONS = fileURLToPath(new URL("../../../../supabase/migrations/", import.meta.url));
const all = readdirSync(MIGRATIONS).filter((file) => file.endsWith(".sql")).sort().map((file) => readFileSync(`${MIGRATIONS}${file}`, "utf8").replace(/^\s*--.*$/gm, ""));
// The migration that has the timer call the report's address.
const migration = all.find((sql) => sql.includes("/api/agents/report")) ?? "";

const jobs = [...migration.matchAll(/cron\.schedule\(\s*'[^']*'\s*,\s*'([^']*)'\s*,\s*(?:\$(\w*)\$([\s\S]*?)\$\2\$|'((?:[^']|'')*)')/g)].map(([, schedule, , dollarQuoted, quoted]) => ({
  schedule: schedule.trim().replace(/\s+/g, " "),
  command: dollarQuoted ?? quoted.replaceAll("''", "'"),
}));
const functions = [...migration.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(?:\w+\.)?(\w+)\s*\([\s\S]*?\$(\w*)\$([\s\S]*?)\$\2\$/gi)].map(([, name, , body]) => ({ name, body }));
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

// The values a field of a schedule stands for ("*", "5", "30-50/10", "0,10"…).
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
function valuesOf(field: string, last: number): number[] {
  const number = (text: string) => (DAYS.includes(text.toLowerCase()) ? DAYS.indexOf(text.toLowerCase()) : Number(text));
  return field.split(",").flatMap((part) => {
    const [range, step = "1"] = part.split("/");
    const [from, to = part.includes("/") ? last : from] = range === "*" ? [0, last] : range.split("-").map(number);
    return Array.from({ length: Math.floor((to - from) / Number(step)) + 1 }, (_, index) => from + index * Number(step));
  });
}

it("is every 10 minutes from 1:30pm to 3:30pm on Mondays, Brisbane time, and at no other time", () => {
  const times = jobs.flatMap(({ schedule }) => {
    const [minutes, hours, , , days] = schedule.split(" ");
    return valuesOf(days, 6).flatMap((day) => valuesOf(hours, 23).flatMap((hour) => valuesOf(minutes, 59).map((minute) => `${day} ${hour}:${String(minute).padStart(2, "0")}`)));
  });
  const wanted = Array.from({ length: 13 }, (_, index) => 3 * 60 + 30 + index * 10).map((minute) => `1 ${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, "0")}`);
  expect([...times].sort()).toEqual([...wanted].sort());
  for (const { schedule } of jobs) expect(schedule).toMatch(/^\S+ \S+ \* \* \S+$/);
});

it("calls the report's address with the timer's password, every time it runs", () => {
  expect(jobs.length, "the jobs in the migration that names the address").toBeGreaterThan(0);
  for (const { schedule, command } of jobs) {
    const code = codeRunBy(command);
    expect(code, schedule).toMatch(/net\.http_post\s*\(/);
    expect(code, schedule).toContain("/api/agents/report");
    expect(code, schedule).toMatch(PASSWORD);
    const password = code.match(PASSWORD)?.[1] ?? "";
    const from = code.split(";").filter((statement) => (password === "(" ? PASSWORD.test(statement) : new RegExp(`\\b${password}\\b`).test(statement)));
    expect(from.some((statement) => SECRET.test(statement)), `${schedule}: where ${password} comes from`).toBe(true);
  }
});

it("adds no report table to the reporting views", () => {
  const TABLES = /agent_(reports|recommendations)\b/;
  expect(all.filter((sql) => /create\s+table[^;(]*agent_reports\b/i.test(sql)), "a migration should make the table").toHaveLength(1);
  const views = all.flatMap((sql) => [...sql.matchAll(/create\s+(?:or\s+replace\s+)?view\s+reporting\.[\s\S]*?;/gi)].map(([view]) => view));
  expect(views.length).toBeGreaterThan(0);
  expect(views.filter((view) => TABLES.test(view))).toEqual([]);
});
