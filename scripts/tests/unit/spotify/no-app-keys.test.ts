// Radia's own Spotify keys are gone (the Client Credentials flow): nothing in
// src/ or scripts/ (the tests aside) reads SPOTIFY_CLIENT_ID or
// SPOTIFY_CLIENT_SECRET or asks Spotify for a client_credentials token, the
// two one-off backfills that used them are deleted with their npm scripts
// (the colour backfill stays), and the docs and comments no longer describe
// Radia's keys as the fallback for people who haven't connected.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const at = (path: string) => join(ROOT, path);
const read = (path: string) => readFileSync(at(path), "utf8");

// Every file under `dir` (repo-relative, with forward slashes), leaving out
// scripts/tests/.
function filesIn(dir: string): string[] {
  const found: string[] = [];
  const walk = (relative: string) => {
    if (relative === "scripts/tests" || relative.endsWith("/node_modules")) return;
    for (const name of readdirSync(at(relative))) {
      const path = `${relative}/${name}`;
      if (statSync(at(path)).isDirectory()) walk(path);
      else found.push(path);
    }
  };
  walk(dir);
  return found;
}

describe("Radia's own Spotify keys", () => {
  it("are read nowhere in src/ or scripts/, and no client_credentials token is asked for", () => {
    const files = [...filesIn("src"), ...filesIn("scripts")];
    expect(files.length).toBeGreaterThan(50);
    expect(files.some((path) => path.startsWith("scripts/tests/"))).toBe(false);
    const mentions = files.filter((path) => /SPOTIFY_CLIENT_ID|SPOTIFY_CLIENT_SECRET|client_credentials/.test(read(path)));
    expect(mentions).toEqual([]);
  });

  it("aren't used by any backfill: the music and explicit backfills are deleted, and the colour one stays", () => {
    expect(existsSync(at("scripts/maintenance/backfill-music.mjs"))).toBe(false);
    expect(existsSync(at("scripts/maintenance/backfill-explicit.mjs"))).toBe(false);
    expect(existsSync(at("scripts/maintenance/backfill-colours.mjs"))).toBe(true);
  });

  it("have no npm scripts left: music:backfill and explicit:backfill are gone, colours:backfill stays", () => {
    const scripts = (JSON.parse(read("package.json")) as { scripts: Record<string, string> }).scripts;
    expect(Object.keys(scripts)).not.toContain("music:backfill");
    expect(Object.keys(scripts)).not.toContain("explicit:backfill");
    expect(scripts["colours:backfill"]).toContain("scripts/maintenance/backfill-colours.mjs");
  });
});

describe("the docs and comments", () => {
  const DESCRIBED_IN = [
    "CLAUDE.md",
    ".claude/rules/home-and-picker.md",
    "src/features/spotify/config.ts",
    "src/features/spotify/lookups.ts",
    "src/lib/music/providers/spotify.ts",
    "src/app/api/search/route.ts",
    "src/lib/music/schema.ts",
  ];

  it("no longer describe Radia's keys as the fallback for people who haven't connected", () => {
    for (const path of DESCRIBED_IN) {
      const text = read(path);
      expect(text, path).not.toMatch(/otherwise[^.\n]{0,40}(Radia['’]s (own )?(keys|credentials)|Client Credentials)/i);
      expect(text, path).not.toMatch(/next lookup uses Radia['’]s keys/i);
      expect(text, path).not.toMatch(/using the app['’]s own keys/i);
    }
  });

  it("no longer mention the deleted backfills", () => {
    for (const path of DESCRIBED_IN) {
      const text = read(path);
      for (const gone of ["music:backfill", "explicit:backfill", "backfill-music", "backfill-explicit"]) {
        expect(text, `${path}: ${gone}`).not.toContain(gone);
      }
    }
  });
});
