// What's kept of a pull request from GitHub (src/features/agents/pull-requests.ts):
// merged ones and the team's open ones, with the description tidied.
import { describe, expect, it } from "vitest";
import { tidyPullRequest } from "@/features/agents/pull-requests";
import { CLOSED_UNMERGED, rawPullRequest, STILL_OPEN } from "./github";

const LIMIT = 8000;
const kept = (changes: Parameters<typeof rawPullRequest>[0]) => tidyPullRequest(rawPullRequest({ number: 41, ...changes }));
const keptWith = (fields: object) => ({ keep: true, pullRequest: expect.objectContaining(fields) });
// The description, or why there isn't one.
function descriptionOf(body: unknown): string {
  const tidied = kept({ body });
  return tidied?.keep ? (tidied.pullRequest.description ?? "") : "(not kept)";
}

describe("a merged pull request", () => {
  it("is kept with its number, title, description, author, labels, state and times", () => {
    const raw = rawPullRequest({
      number: 97,
      title: "Golden records",
      body: "One each, every week.",
      user: { login: "LMx34", type: "User" },
      labels: [{ id: 1, name: "feature" }, { id: 2, name: "database" }],
      created_at: "2026-12-28T01:02:03Z",
      merged_at: "2026-12-30T04:05:06Z",
      updated_at: "2026-12-31T07:08:09Z",
    });
    const tidied = tidyPullRequest(raw);
    expect(tidied).toEqual({
      keep: true,
      pullRequest: {
        number: 97,
        title: "Golden records",
        description: "One each, every week.",
        author: "LMx34",
        labels: ["feature", "database"],
        state: "merged",
        opened_at: expect.any(String),
        merged_at: expect.any(String),
        updated_at: expect.any(String),
      },
    });
    const times = tidied?.keep ? [tidied.pullRequest.opened_at, tidied.pullRequest.merged_at, tidied.pullRequest.updated_at] : [];
    expect(times.map((time) => Date.parse(String(time)))).toEqual(["2026-12-28T01:02:03Z", "2026-12-30T04:05:06Z", "2026-12-31T07:08:09Z"].map(Date.parse));
  });

  it.each(["OWNER", "MEMBER", "COLLABORATOR", "CONTRIBUTOR", "FIRST_TIME_CONTRIBUTOR", "NONE"])("is kept whoever wrote it (%s)", (association) => {
    expect(kept({ author_association: association })).toEqual(keptWith({ number: 41, state: "merged" }));
  });

  it("is kept when a bot wrote it", () => {
    expect(kept({ user: { login: "dependabot[bot]", type: "Bot" }, author_association: "CONTRIBUTOR" })).toEqual(keptWith({ author: "dependabot[bot]", state: "merged" }));
  });
});

describe("an open pull request", () => {
  it.each(["OWNER", "MEMBER", "COLLABORATOR"])("is kept from the team (%s)", (association) => {
    expect(kept({ ...STILL_OPEN, author_association: association })).toEqual(keptWith({ number: 41, state: "open", merged_at: null }));
  });

  it.each(["CONTRIBUTOR", "FIRST_TIME_CONTRIBUTOR", "FIRST_TIMER", "MANNEQUIN", "NONE"])("is left out from anyone else (%s)", (association) => {
    expect(kept({ ...STILL_OPEN, author_association: association })).toEqual({ keep: false, number: 41 });
  });

  it("is left out from a bot", () => {
    const bot = { user: { login: "dependabot[bot]", type: "Bot" }, author_association: "CONTRIBUTOR" };
    expect(kept({ ...STILL_OPEN, ...bot })).toEqual({ keep: false, number: 41 });
  });
});

it("leaves out one closed without merging, even from the owner", () => {
  expect(kept({ ...CLOSED_UNMERGED, author_association: "OWNER" })).toEqual({ keep: false, number: 41 });
});

describe("the description", () => {
  it("loses its HTML comments, however many and however long, and keeps the rest", () => {
    const body = "<!-- a note -->First part.\n\n<!-- tdd-lock\nscripts/tests/a.test.ts 1234abcd\nscripts/tests/b.test.ts 5678abcd\n-->\n\nSecond part.<!---->";
    expect(descriptionOf(body).replace(/\s+/g, " ").trim()).toBe("First part. Second part.");
  });

  it("is cut to 8,000 characters", () => {
    expect(descriptionOf("a".repeat(LIMIT))).toBe("a".repeat(LIMIT));
    expect(descriptionOf("a".repeat(LIMIT + 1))).toBe("a".repeat(LIMIT));
  });

  it("is cut after its comments are removed, so they don't use up its length", () => {
    expect(descriptionOf(`<!-- ${"x".repeat(LIMIT)} -->${"b".repeat(100)}`).trim()).toBe("b".repeat(100));
  });

  it.each([["null", null], ["empty", ""]])("can be missing (%s)", (_name, body) => {
    expect(kept({ body })).toEqual(keptWith({ number: 41 }));
    expect(descriptionOf(body)).toBe("");
  });
});

it("gives null for anything that isn't a pull request", () => {
  // A good one first, so that giving null to everything doesn't pass.
  expect(kept({})).toEqual(keptWith({ number: 41 }));
  const without = (field: string) => Object.fromEntries(Object.entries(rawPullRequest()).filter(([name]) => name !== field));
  const malformed = [
    null,
    undefined,
    "text",
    7,
    [],
    {},
    { message: "API rate limit exceeded" },
    without("number"),
    without("title"),
    without("state"),
    without("created_at"),
    { ...rawPullRequest(), number: "12" },
    { ...rawPullRequest(), title: { text: "no" } },
    { ...rawPullRequest(), created_at: "yesterday" },
  ];
  expect(malformed.map((raw) => tidyPullRequest(raw))).toEqual(malformed.map(() => null));
});
