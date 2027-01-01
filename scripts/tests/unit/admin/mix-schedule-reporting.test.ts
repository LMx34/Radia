// Draft prompts stay out of the weekly report: reporting.mix_weeks, as the
// newest migration to make it leaves it, keeps only confirmed prompts. (The
// app's API can't read the reporting schema, so the migrations are read
// instead, as in ../feedback/reporting.test.ts.)
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const folder = fileURLToPath(new URL("../../../../supabase/migrations/", import.meta.url));

it("leaves drafts out of the weekly report's Midweek Mix view", () => {
  const views = readdirSync(folder)
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .flatMap((file) =>
      readFileSync(join(folder, file), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, " ")
        .replace(/--.*$/gm, " ")
        .replaceAll('"', "")
        .split(";"),
    )
    .filter((sql) => /\bcreate\s+(or\s+replace\s+)?view\s+reporting\.mix_weeks\b/i.test(sql));
  // As a condition for being confirmed, not just a column it shows.
  expect(views.at(-1)).toMatch(/\b(where|and)\s+\(*\s*(\w+\.)*confirmed\b(?!\s*(=\s*false|is\s+(not|false)))/i);
});
