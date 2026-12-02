// supabase/schema.sql: one readable copy of the database's tables, kept up
// to date by `npm run db:schema`.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = (path: string) => fileURLToPath(new URL(`../../../../../${path}`, import.meta.url));
const SCHEMA = root("supabase/schema.sql");

function read(path: string) {
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

// Every table in the generated types: `"name": {` followed by its Row.
function tableNames() {
  const types = readFileSync(root("src/lib/database.types.ts"), "utf8");
  const tables = types.slice(types.indexOf("Tables: {"), types.indexOf("Views: {"));
  return [...tables.matchAll(/"([a-z_][a-z0-9_]*)":\s*\{\s*Row:/g)].map((match) => match[1]);
}

const name = (table: string) => `(?:"?public"?\\.)?"?${table}"?`;

describe("supabase/schema.sql", () => {
  it("finds the tables in the generated types (a check of this test itself)", () => {
    expect(tableNames()).toEqual(expect.arrayContaining(["profiles", "picks", "comments", "likes", "groups"]));
    expect(existsSync(SCHEMA), "supabase/schema.sql should exist").toBe(true);
  });

  it("has a create table statement for every table", () => {
    const schema = read(SCHEMA);
    const missing = tableNames().filter(
      (table) => !new RegExp(`create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?${name(table)}\\s*\\(`, "i").test(schema),
    );
    expect(schema).not.toBe("");
    expect(missing).toEqual([]);
  });

  it("enables row-level security on every table", () => {
    const schema = read(SCHEMA);
    const missing = tableNames().filter(
      (table) =>
        !new RegExp(`alter\\s+table\\s+(?:only\\s+)?${name(table)}\\s+enable\\s+row\\s+level\\s+security`, "i").test(schema),
    );
    expect(schema).not.toBe("");
    expect(missing).toEqual([]);
  });

  it("holds the schema only, no rows", () => {
    const schema = read(SCHEMA);
    expect(schema).not.toBe("");
    expect(schema).not.toMatch(/^\s*insert\s+into\b/im);
    expect(schema).not.toMatch(/^\s*copy\s+.*\bfrom\s+stdin/im);
  });
});

describe("npm run db:schema", () => {
  it("is a script in package.json, and doesn't target the live project", () => {
    const scripts = JSON.parse(readFileSync(root("package.json"), "utf8")).scripts as Record<string, string>;
    expect(typeof scripts["db:schema"]).toBe("string");
    expect(scripts["db:schema"]).not.toMatch(/--live\b|\.env\.local\b/);
  });
});
