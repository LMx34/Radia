// Feedback stays out of the weekly report: nothing in supabase/migrations/
// that makes the reporting views, or gives the radia_reporter login access,
// mentions it. (The app's API can't read the reporting schema, so the
// migrations are read instead.)
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const folder = fileURLToPath(new URL("../../../../supabase/migrations/", import.meta.url));

// Every statement, without its comments.
const statements = readdirSync(folder)
  .filter((file) => file.endsWith(".sql"))
  .flatMap((file) =>
    readFileSync(join(folder, file), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/--.*$/gm, " ")
      .replaceAll('"', "")
      .split(";"),
  );

it("keeps the feedback table out of the reporting views and away from the reporting login", () => {
  const tables = statements.filter((sql) => /\bcreate\s+table\s+(if\s+not\s+exists\s+)?public\.feedback\b/i.test(sql));
  expect(tables, "the migration that creates public.feedback").toHaveLength(1);

  // The views themselves, the private ones they're built on, and grants.
  const views = statements.filter((sql) => /\bview\s+(if\s+not\s+exists\s+)?(reporting\.|private\.reporting_)/i.test(sql));
  expect(views.some((sql) => /reporting\.people\b/i.test(sql)), "finds the views there are").toBe(true);
  const grants = statements.filter((sql) => /\bgrant\b[\s\S]*\bradia_reporter\b/i.test(sql));
  expect([...views, ...grants].filter((sql) => /feedback/i.test(sql))).toEqual([]);
});
