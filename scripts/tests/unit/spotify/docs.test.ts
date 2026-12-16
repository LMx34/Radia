// Connecting Spotify, the documentation: CLAUDE.md and the database and
// home-and-picker rules describe the connection (its table, its switch and the
// 6-month expiry) and no longer say people never log into Spotify, and
// .env.example lists the new settings without values.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(fileURLToPath(new URL(`../../../../${path}`, import.meta.url)), "utf8");
const DOCS = ["CLAUDE.md", ".claude/rules/database.md", ".claude/rules/home-and-picker.md"];

describe("the documentation", () => {
  it("no longer says people never log into Spotify", () => {
    for (const path of DOCS) {
      expect(read(path), path).not.toMatch(/never log (in|into|in to) Spotify/i);
    }
  });

  it("describes the connection's table, its switch and the 6-month expiry", () => {
    for (const path of DOCS) {
      const text = read(path);
      expect(text, path).toContain("spotify_connections");
      expect(text, path).toContain("SPOTIFY_OAUTH_ENABLED");
      expect(text, path).toMatch(/\b(6|six)[- ]months?\b/i);
    }
  });

  it("lists the new settings in .env.example, without values", () => {
    const lines = read(".env.example").split(/\r?\n/);
    for (const name of ["SPOTIFY_OAUTH_CLIENT_ID", "SPOTIFY_OAUTH_CLIENT_SECRET", "SPOTIFY_OAUTH_REDIRECT_URI", "SPOTIFY_TOKEN_KEY"]) {
      const line = lines.find((each) => each.startsWith(`${name}=`));
      expect(line, name).toBe(`${name}=`);
    }
  });
});
