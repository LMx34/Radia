// The admin centre's Feedback page (src/app/admin/feedback/page.tsx), for
// admins only: cards for the number of responses and each rating's average,
// then every response with who sent it, when, and each answer beside its
// question. The database is the fake; the page and its loader are the real ones.
import { createElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EASE, ENJOYMENT, IMPROVEMENT, PROBLEM, QUESTIONS, RECOMMEND } from "../feedback/questions";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";
import { sections, textOf, visible } from "./markup";
import { all, hasClass, parse, wordsOf, type Node } from "./outline";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => createElement("a", { href }, children),
}));

const { default: AdminFeedbackPage } = await import("@/app/admin/feedback/page");

const SUMMARY = "rpc:admin_feedback_summary";
const LIST = "rpc:admin_feedback";
const SUMMARY_ROW = {
  responses: 612,
  enjoyment_count: 409,
  ease_count: 388,
  recommend_count: 277,
  enjoyment_average: 4.3,
  ease_average: 4,
  recommend_average: 7.94,
};
const response = (number: number, changes: Record<string, unknown> = {}) => ({
  id: `f000000${number}-0000-4000-8000-000000000000`,
  user_id: "56565656-5656-4565-8565-565656565656",
  display_name: "Samantha",
  sent_at: "2026-12-30T15:05:00+00:00", // Thursday 31 December, 1:05am in Brisbane
  enjoyment: 5,
  ease: 3,
  recommend: 8,
  improvement: "Longer previews",
  problem: "Search froze",
  ...changes,
});

// The page's markup, and anything thrown while drawing it.
async function open(): Promise<{ markup: string; thrown: unknown[] }> {
  const thrown: unknown[] = [];
  try {
    const props = { searchParams: Promise.resolve({}), params: Promise.resolve({}) };
    const stream = await renderToReadableStream(createElement(AdminFeedbackPage as never, props as never), {
      onError: (error) => void thrown.push(error),
      progressiveChunkSize: Number.MAX_SAFE_INTEGER,
    });
    await stream.allReady;
    return { markup: await new Response(stream).text(), thrown };
  } catch (error) {
    return { markup: "", thrown: [...thrown, error] };
  }
}
const read = async () => wordsOf(parse((await open()).markup));

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  fake().answer("rpc:is_admin", { data: true });
  fake().answer(SUMMARY, { data: [SUMMARY_ROW] });
  fake().answer(LIST, { data: [response(1)] });
});

describe("who can open the Feedback page", () => {
  it("says not found to someone who isn't an admin, and loads no feedback", async () => {
    fake().answer("rpc:is_admin", { data: false });
    const { markup, thrown } = await open();
    expect(thrown).toContainEqual(expect.objectContaining({ message: "notFound" }));
    expect([SUMMARY, LIST].filter((key) => fake().wasCalled(key))).toEqual([]);
    expect(textOf(markup)).not.toContain("Samantha");
  });

  it("sends a logged-out visitor to the login page, and loads no feedback", async () => {
    signOut();
    const { thrown } = await open();
    expect(thrown).toContainEqual(expect.objectContaining({ url: "/login" }));
    expect([SUMMARY, LIST].filter((key) => fake().wasCalled(key))).toEqual([]);
  });

  it("opens for an admin, headed Feedback", async () => {
    const { markup, thrown } = await open();
    expect(textOf(markup.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? "")).toBe("Feedback");
    expect(thrown).toEqual([]);
  });
});

describe("the cards", () => {
  const cardsWith = (markup: string, ...parts: RegExp[]) => sections(visible(markup)).filter((text) => parts.every((part) => part.test(text)));

  it("counts every response, not just the ones listed", async () => {
    expect(cardsWith((await open()).markup, /responses?/i, /\b612\b/)).toHaveLength(1);
  });

  it("gives each rating's average to one decimal place, with its scale and how many answered", async () => {
    const { markup } = await open();
    expect(cardsWith(markup, /\b4\.3\b/, /out of 5\b/, /\b409\b/), "enjoyment").toHaveLength(1);
    expect(cardsWith(markup, /\b4\.0\b/, /out of 5\b/, /\b388\b/), "ease").toHaveLength(1);
    expect(cardsWith(markup, /\b7\.9\b/, /out of 10\b/, /\b277\b/), "recommend").toHaveLength(1);
  });

  it("shows – for a rating nobody has answered", async () => {
    fake().answer(SUMMARY, {
      data: [{ ...SUMMARY_ROW, enjoyment_count: 0, recommend_count: 0, enjoyment_average: null, recommend_average: null }],
    });
    const { markup, thrown } = await open();
    expect(thrown).toEqual([]);
    expect(cardsWith(markup, /(^|\s)–(\s|$)/).filter((text) => !text.includes("Samantha"))).toHaveLength(2);
    expect(cardsWith(markup, /\b4\.0\b/, /\b388\b/)).toHaveLength(1);
    expect(textOf(markup)).not.toMatch(/NaN|null|undefined/);
  });

  it("puts the four cards above the responses", async () => {
    const words = await read();
    const last = words.indexOf("Samantha");
    expect(last).toBeGreaterThan(-1);
    for (const figure of ["612", "4.3", "4.0", "7.9"]) {
      expect(words.indexOf(figure), figure).toBeGreaterThan(-1);
      expect(words.indexOf(figure), figure).toBeLessThan(last);
    }
  });
});

describe("the responses", () => {
  // What follows each question in a response's words, up to the next one.
  function answersIn(words: string): string[] {
    const from = words.indexOf("Samantha");
    const shown = words.slice(from === -1 ? words.length : from);
    return QUESTIONS.map((question) => {
      const at = shown.indexOf(question);
      if (at === -1) return "(question missing)";
      const rest = shown.slice(at + question.length);
      const next = QUESTIONS.map((other) => rest.indexOf(other)).filter((place) => place !== -1);
      return rest.slice(0, next.length ? Math.min(...next) : undefined).replace(/^[\s:“"]+/, "").trim();
    });
  }

  it("shows who sent it and when, in Brisbane time", async () => {
    const words = await read();
    expect(words).toContain("Samantha");
    expect(words).toMatch(/\b31 Dec(ember)?\b/);
    expect(words).toMatch(/(?<!\d)0?1:05/);
    expect(words).not.toMatch(/\b30 Dec|15:05|3:05/);
  });

  it("shows each answer next to its question", async () => {
    const [enjoyment, ease, recommend, improvement, problem] = answersIn(await read());
    expect(enjoyment, ENJOYMENT).toMatch(/^5\b/);
    expect(ease, EASE).toMatch(/^3\b/);
    expect(recommend, RECOMMEND).toMatch(/^8\b/);
    expect(improvement, IMPROVEMENT).toMatch(/^Longer previews/);
    expect(problem, PROBLEM).toMatch(/^Search froze/);
  });

  it("shows – for a question left blank, and 0 as 0", async () => {
    fake().answer(LIST, { data: [response(1, { enjoyment: null, ease: null, recommend: 0, improvement: null, problem: null })] });
    const [enjoyment, ease, recommend, improvement, problem] = answersIn(await read());
    for (const blank of [enjoyment, ease, improvement, problem]) expect(blank).toMatch(/^–/);
    expect(recommend).toMatch(/^0\b/);
  });

  it("lists them newest first, with someone who sent twice appearing twice", async () => {
    fake().answer(LIST, {
      data: [
        response(3, { improvement: "Third thought" }),
        response(2, { display_name: "Riley", sent_at: "2026-12-29T03:00:00+00:00", improvement: "Second thought" }),
        response(1, { sent_at: "2026-12-28T03:00:00+00:00", improvement: "First thought" }),
      ],
    });
    const words = await read();
    expect(words.match(/Samantha|Riley|\w+ thought/g)).toEqual(["Samantha", "Third thought", "Riley", "Second thought", "Samantha", "First thought"]);
  });

  it("keeps the line breaks in text", async () => {
    fake().answer(LIST, { data: [response(1, { improvement: "First line\nSecond line" })] });
    const page = parse((await open()).markup);
    // Either real line breaks that are shown as such, or <br>s.
    const kept = (node: Node, inherited = false): boolean => {
      const shown = inherited || ["whitespace-pre-line", "whitespace-pre-wrap", "whitespace-break-spaces"].some((name) => hasClass(node, name));
      return node.children.some((child, index) => {
        if (typeof child !== "string") return kept(child, shown);
        if (child.includes("First line\nSecond line")) return shown;
        const next = node.children[index + 1];
        return child.trim() === "First line" && typeof next === "object" && next.tag === "br";
      });
    };
    expect(kept(page)).toBe(true);
  });

  it("shows HTML and links in feedback as plain text", async () => {
    const typed = '<b>Bold</b> <img src="x"> https://example.com/offer';
    fake().answer(LIST, { data: [response(1, { improvement: typed, problem: "<script>alert(1)</script>" })] });
    const page = parse((await open()).markup);
    expect(wordsOf(page)).toContain(typed);
    expect(wordsOf(page)).toContain("<script>alert(1)</script>");
    expect(all(page, (one) => ["b", "img"].includes(one.tag))).toEqual([]);
    expect(all(page, "a").filter((link) => (link.attributes.href ?? "").includes("example.com"))).toEqual([]);
  });
});

describe("with nothing to show", () => {
  it("says No feedback yet when there are no responses", async () => {
    fake().answer(SUMMARY, {
      data: [{ responses: 0, enjoyment_count: 0, ease_count: 0, recommend_count: 0, enjoyment_average: null, ease_average: null, recommend_average: null }],
    });
    fake().answer(LIST, { data: [] });
    const { markup, thrown } = await open();
    expect(textOf(markup)).toContain("No feedback yet");
    expect(textOf(markup)).not.toMatch(/NaN|null|undefined/);
    expect(thrown).toEqual([]);
  });

  it.each([SUMMARY, LIST])("says it couldn't be loaded, like the other admin pages, when %s fails", async (key) => {
    fake().answer(key, { error: { code: "XX000", message: "down" } });
    const { markup, thrown } = await open();
    expect(textOf(markup)).toMatch(/Couldn’t load .+\. Please try again\./);
    expect(textOf(markup)).not.toContain("No feedback yet");
    expect(thrown).toEqual([]);
  });
});
