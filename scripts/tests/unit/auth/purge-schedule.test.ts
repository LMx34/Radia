// Unique display names: Supabase Cron runs purge_unconfirmed_accounts at
// least hourly, with its default of 24 hours, so a new Google sign-up that
// never confirms its name doesn't leave an account behind. The schedule is
// set in a migration (cron.schedule), read here from supabase/migrations/.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const MIGRATIONS = fileURLToPath(new URL("../../../../supabase/migrations/", import.meta.url));

type Scheduled = { name: string; schedule: string; command: string; at: number };

// Every cron.schedule('name', 'schedule', 'command' or $$command$$) and
// cron.unschedule('name') in the migrations, in the order they run.
function cronStatements() {
  const files = readdirSync(MIGRATIONS).filter((file) => file.endsWith(".sql")).sort();
  const scheduled: Scheduled[] = [];
  const unscheduled: { name: string; at: number }[] = [];
  let at = 0;
  for (const file of files) {
    const sql = readFileSync(join(MIGRATIONS, file), "utf8");
    const statement =
      /cron\.schedule\(\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*(\$\$[\s\S]*?\$\$|'(?:[^']|'')*')\s*\)|cron\.unschedule\(\s*'([^']*)'\s*\)/g;
    for (const match of sql.matchAll(statement)) {
      at += 1;
      if (match[4] !== undefined) unscheduled.push({ name: match[4], at });
      else scheduled.push({ name: match[1], schedule: match[2], command: match[3], at });
    }
  }
  return { scheduled, unscheduled };
}

// The job that runs purge_unconfirmed_accounts, as the migrations leave it.
function purgeJob(): Scheduled | null {
  const { scheduled, unscheduled } = cronStatements();
  const jobs = scheduled.filter((job) => job.command.includes("purge_unconfirmed_accounts"));
  const job = jobs.at(-1);
  if (!job) return null;
  const removedLater = unscheduled.some((entry) => entry.name === job.name && entry.at > job.at);
  return removedLater ? null : job;
}

// True for a pg_cron schedule that runs at least once an hour: "N seconds",
// or five fields whose hour, day, month and weekday are all "every".
function atLeastHourly(schedule: string): boolean {
  const seconds = /^\s*(\d+) seconds?\s*$/.exec(schedule);
  if (seconds) return Number(seconds[1]) >= 1 && Number(seconds[1]) <= 59;
  const fields = schedule.trim().split(/\s+/);
  if (fields.length !== 5) return false;
  const [minute, hour, day, month, weekday] = fields;
  const validMinute = /^(\*|\*\/\d+|\d+(-\d+)?(,\d+(-\d+)?)*)$/.test(minute);
  const everyHour = hour === "*" || hour === "*/1";
  return validMinute && everyHour && day === "*" && month === "*" && weekday === "*";
}

describe("the schedule for purge_unconfirmed_accounts", () => {
  it("is set up with Supabase Cron in a migration", () => {
    const job = purgeJob();
    expect(job, "no cron.schedule runs purge_unconfirmed_accounts").not.toBeNull();
  });

  it("runs at least hourly", () => {
    const job = purgeJob();
    expect(atLeastHourly(job?.schedule ?? ""), job?.schedule ?? "no schedule").toBe(true);
  });

  it("uses the default of 24 hours", () => {
    const command = purgeJob()?.command ?? "";
    expect(command).toMatch(
      // No argument, or '24 hours' (its quotes doubled inside a quoted command).
      /purge_unconfirmed_accounts\(\s*(\)|(interval\s+)?'{1,2}24 hours'{1,2}(::interval)?\s*\))/,
    );
  });
});
