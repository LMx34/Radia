// The Midweek Mix test-prompt script's two decisions
// (scripts/setup/mix-test-prompt.mjs): whether it may run at all, which must
// never be against the live project, and the prompt it would add. Every .env
// file here is made up, in a temporary folder.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { testPromptRow, whyNotTestOnly } from "../../../setup/mix-test-prompt.mjs";

const TEST_FILE = ".env.development.local";
const LIVE_FILE = ".env.local";
const TEST_URL = "https://made-up-test.supabase.co";
const LIVE_URL = "https://made-up-live.supabase.co";

type Settings = Record<string, string>;
const settingsFor = (url: string, name: string): Settings => ({
  NEXT_PUBLIC_SUPABASE_URL: url,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: `made-up-${name}-publishable-key`,
  SUPABASE_SECRET_KEY: `made-up-${name}-secret-key`,
});
const TEST = settingsFor(TEST_URL, "test");
const LIVE = settingsFor(LIVE_URL, "live");

let folder = "";
function writeSettings(file: string, settings: Settings) {
  const lines = Object.entries(settings).map(([name, value]) => `${name}=${value}\n`);
  writeFileSync(join(folder, file), lines.join(""));
}

// A reason in words: any text that isn't blank.
const aReason = expect.stringMatching(/\S/);

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "radia-mix-test-prompt-"));
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

describe("when the script may run", () => {
  it("may run with complete test settings that aren't the live project's", () => {
    writeSettings(TEST_FILE, TEST);
    writeSettings(LIVE_FILE, LIVE);
    expect(whyNotTestOnly([], folder)).toBeNull();
  });

  it("may run on a computer with no live settings at all", () => {
    writeSettings(TEST_FILE, TEST);
    expect(whyNotTestOnly([], folder)).toBeNull();
  });

  it("may run with its own options, even if the prompt's text mentions live", () => {
    writeSettings(TEST_FILE, TEST);
    writeSettings(LIVE_FILE, LIVE);
    const args = ["--minutes", "5", "--opens-in", "2", "--prompt", "A song you'd love to hear live"];
    expect(whyNotTestOnly(args, folder)).toBeNull();
  });
});

describe("when the script refuses to run", () => {
  it.each([
    ["on its own", ["--live"]],
    ["before other options", ["--live", "--minutes", "5"]],
    ["after other options", ["--minutes", "5", "--prompt", "A test prompt", "--live"]],
  ])("refuses --live %s, even with good test settings", (_where, args) => {
    writeSettings(TEST_FILE, TEST);
    writeSettings(LIVE_FILE, LIVE);
    expect(whyNotTestOnly(args, folder)).toEqual(aReason);
  });

  it("refuses --live when only the live settings are there", () => {
    writeSettings(LIVE_FILE, LIVE);
    expect(whyNotTestOnly(["--live"], folder)).toEqual(aReason);
  });

  it("refuses when there are no settings at all", () => {
    expect(whyNotTestOnly([], folder)).toEqual(aReason);
  });

  it("refuses when the test settings are missing, rather than use the live ones", () => {
    writeSettings(LIVE_FILE, LIVE);
    expect(whyNotTestOnly([], folder)).toEqual(aReason);
  });

  it.each(Object.keys(TEST))("refuses when the test settings have no %s, rather than take it from the live ones", (name) => {
    const incomplete = Object.fromEntries(Object.entries(TEST).filter(([key]) => key !== name));
    writeSettings(TEST_FILE, incomplete);
    writeSettings(LIVE_FILE, LIVE);
    expect(whyNotTestOnly([], folder)).toEqual(aReason);
  });

  it.each(Object.keys(TEST))("refuses when the test settings have an empty %s", (name) => {
    writeSettings(TEST_FILE, { ...TEST, [name]: "" });
    writeSettings(LIVE_FILE, LIVE);
    expect(whyNotTestOnly([], folder)).toEqual(aReason);
  });

  it("refuses when the test settings point at the live project", () => {
    writeSettings(TEST_FILE, { ...TEST, NEXT_PUBLIC_SUPABASE_URL: LIVE_URL });
    writeSettings(LIVE_FILE, LIVE);
    expect(whyNotTestOnly([], folder)).toEqual(aReason);
  });

  it("refuses when they point at the live project, written with a slash at the end", () => {
    writeSettings(TEST_FILE, { ...TEST, NEXT_PUBLIC_SUPABASE_URL: `${LIVE_URL}/` });
    writeSettings(LIVE_FILE, LIVE);
    expect(whyNotTestOnly([], folder)).toEqual(aReason);
  });
});

const MINUTE = 60 * 1000;
const NOW = new Date("2026-12-15T02:30:20.500Z");
const LAST_FREE_DATE = "2026-11-24"; // a Tuesday, two days before Radia launched
const ISO_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/;

type Options = Parameters<typeof testPromptRow>[0];
const rowFor = (options: Partial<Options> = {}) => testPromptRow({ now: NOW, taken: [], ...options });

// When the row opens and closes, in minutes after `now`.
function timesOf(row: ReturnType<typeof testPromptRow> | undefined, now = NOW) {
  const minutesAfter = (time: string | undefined) => (Date.parse(time ?? "") - now.getTime()) / MINUTE;
  return { opens: minutesAfter(row?.opens_at), closes: minutesAfter(row?.closes_at) };
}

const weekday = (date: string | undefined) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });

// `count` Tuesdays going back from 24 November 2026.
const lastTuesdays = (count: number) =>
  Array.from({ length: count }, (_, week) =>
    new Date(Date.parse(`${LAST_FREE_DATE}T00:00:00Z`) - week * 7 * 24 * 60 * MINUTE).toISOString().slice(0, 10),
  );

describe("when the test prompt opens and closes", () => {
  it("is open straight away and closes 10 minutes later by default", () => {
    expect(timesOf(rowFor())).toEqual({ opens: 0, closes: 10 });
  });

  it("stays open for the minutes asked for", () => {
    expect(timesOf(rowFor({ minutes: 25 }))).toEqual({ opens: 0, closes: 25 });
  });

  it("opens later when asked to, and is open for the full time from then", () => {
    expect(timesOf(rowFor({ opensIn: 5 }))).toEqual({ opens: 5, closes: 15 });
    expect(timesOf(rowFor({ opensIn: 3, minutes: 2 }))).toEqual({ opens: 3, closes: 5 });
  });

  it("accepts the shortest and longest times (1 and 1440 minutes open, 0 and 1440 until it opens)", () => {
    expect(timesOf(rowFor({ minutes: 1, opensIn: 0 }))).toEqual({ opens: 0, closes: 1 });
    expect(timesOf(rowFor({ minutes: 1440, opensIn: 1440 }))).toEqual({ opens: 1440, closes: 2880 });
  });

  it("gives both times as ISO strings", () => {
    const row = rowFor();
    expect([row?.opens_at, row?.closes_at]).toEqual([expect.stringMatching(ISO_TIME), expect.stringMatching(ISO_TIME)]);
  });

  it.each([0, -1, 1441, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("refuses to be open for %s minutes", (minutes) => {
    expect(() => rowFor({ minutes })).toThrow(/\S/);
  });

  it.each([-1, 1441, 0.5, Number.NaN, Number.POSITIVE_INFINITY])("refuses to open in %s minutes", (opensIn) => {
    expect(() => rowFor({ opensIn })).toThrow(/\S/);
  });
});

describe("the test prompt's text", () => {
  it("uses the text it's given", () => {
    expect(rowFor({ prompt: "A song for driving home at 2am" })?.prompt).toBe("A song for driving home at 2am");
  });

  it("has text of its own otherwise, which the database accepts (not blank, at most 200 characters)", () => {
    expect(rowFor()?.prompt).toEqual(expect.stringMatching(/^(?=[\s\S]*\S)[\s\S]{1,200}$/));
  });

  it("gives only the four fields to add", () => {
    expect(Object.keys(rowFor() ?? {}).sort()).toEqual(["closes_at", "opens_at", "opens_on", "prompt"]);
  });
});

describe("the date the test prompt is filed under", () => {
  // Checks the date is a real one, a Tuesday, on or before 24 November 2026
  // and free.
  function expectFreeTuesday(date: string | undefined, taken: string[]) {
    expect(date).toEqual(expect.stringMatching(/^\d{4}-\d\d-\d\d$/));
    expect(weekday(date)).toBe("Tuesday");
    expect((date ?? "9999") <= LAST_FREE_DATE).toBe(true);
    expect(taken).not.toContain(date);
  }

  it("is a Tuesday on or before 24 November 2026", () => {
    expectFreeTuesday(rowFor()?.opens_on, []);
  });

  it("stays before Radia's launch whenever the script is run, even on a Tuesday years later", () => {
    for (const now of ["2026-12-15T02:30:00Z", "2027-03-02T00:00:00Z", "2031-07-08T13:59:59Z"]) {
      expectFreeTuesday(rowFor({ now: new Date(now) })?.opens_on, []);
    }
  });

  it("skips dates that are already taken", () => {
    const first = rowFor()?.opens_on;
    const taken = [first ?? "", LAST_FREE_DATE];
    expectFreeTuesday(rowFor({ taken })?.opens_on, taken);
  });

  it("still finds a free one after hundreds of test prompts, in whatever order the dates come", () => {
    const inOrder = lastTuesdays(300);
    expectFreeTuesday(rowFor({ taken: inOrder })?.opens_on, inOrder);
    const reversed = [...inOrder].reverse();
    expectFreeTuesday(rowFor({ taken: reversed })?.opens_on, reversed);
  });

  it("isn't affected by real prompts' dates after the launch", () => {
    const taken = ["2026-12-15", "2026-12-22", "2030-01-01"];
    expectFreeTuesday(rowFor({ taken })?.opens_on, taken);
  });
});
