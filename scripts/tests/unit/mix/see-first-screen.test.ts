// The Midweek Mix pop-out from its address, before you've answered:
// MixScreen (src/features/mix/screen.tsx) loads the rack whenever there's a
// mix, not only once you've answered, and both ways of opening /mix (over a
// page, and directly) read ?add=1 and ?person= from the address. Rendered to
// markup as the server sends it, reading the pretend Supabase client.
import { createElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MixOverPage from "@/app/(app)/@modal/(.)mix/page";
import MixPage from "@/app/(app)/mix/page";
import { MixScreen } from "@/features/mix/screen";
import type { MixAnswerRow } from "@/lib/db/mix";
import { fake, type FakeAnswer } from "../support/fake-supabase";
import { answerLikeSupabase, PROMPT, WEDNESDAY_NOON } from "./answer-kit";
import { part, searchBoxes, story, viewOf, words } from "./markup-kit";
import { answerWithAuthor } from "./rack-kit";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode; onClick?: unknown }) => {
    delete rest.onClick;
    return createElement("a", { href, ...rest }, children);
  },
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, back() {}, forward() {}, prefetch() {} }),
  usePathname: () => "/mix",
  useSearchParams: () => new URLSearchParams(),
}));

const SAM = "00000001-0000-4000-8000-000000000001";
const RILEY = "00000002-0000-4000-8000-000000000002";
const THEIRS = [
  answerWithAuthor("a0000001-0000-4000-8000-000000000001", SAM, "Sam", { spotify_track_id: "TSam", created_at: "2026-12-16T01:00:00+00:00" }),
  answerWithAuthor("a0000002-0000-4000-8000-000000000002", RILEY, "Riley", { spotify_track_id: "TRiley", created_at: "2026-12-16T03:00:00+00:00" }),
];
const UNLOADED = "Couldn’t load the answers. Close the mix and try again.";

// mix_answers as the database gives it to someone who hasn't answered: none
// of their own (a query for one user's answer), and everyone else's
// otherwise, whichever is asked for first.
function othersHaveAnswered(others: FakeAnswer & { data?: MixAnswerRow[] }) {
  const client = fake().client as unknown as { from: (table: string) => Record<string, unknown> };
  const from = client.from;
  client.from = (table: string) => {
    const query = from(table);
    if (table !== "mix_answers") return query;
    let yours = false;
    const eq = query.eq as (...args: unknown[]) => unknown;
    query.eq = (...args: unknown[]) => {
      if (args[0] === "user_id") yours = true;
      eq(...args);
      return query;
    };
    query.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(yours ? { data: null, error: null, count: null } : { data: null, error: null, count: null, ...others }).then(resolve, reject);
    return query;
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(WEDNESDAY_NOON);
  vi.spyOn(console, "error").mockImplementation(() => {});
  answerLikeSupabase(fake());
  fake().answer("table:mix_prompts", { data: [PROMPT] });
  for (const table of ["mix_views", "mix_comments", "mix_likes"]) fake().answer(`table:${table}`, { data: [] });
  othersHaveAnswered({ data: THEIRS });
});

afterEach(() => {
  vi.useRealTimers();
});

async function markupOf(element: ReactNode): Promise<string> {
  const stream = await renderToReadableStream(element, { onError: () => {} });
  await stream.allReady;
  return new Response(stream).text();
}

const screen = ({ person = null, add = false }: { person?: string | null; add?: boolean } = {}) =>
  markupOf(createElement(MixScreen, { person: Promise.resolve(person), add: Promise.resolve(add) }));

describe("MixScreen, while it's open and you haven't answered", () => {
  it("loads and shows everyone's answers, with the blank CD", async () => {
    const markup = await screen();
    expect(viewOf(markup)).toBe("answer");
    expect(part(markup, "cd")).toHaveLength(2);
    expect(part(markup, "add-yours")).toHaveLength(1);
  });

  it("opens the player at the person in the address", async () => {
    expect(story(await screen({ person: RILEY }))).toEqual({ place: "Answer 2 of 2", name: "Riley" });
  });

  it("opens the search when the address asks for it", async () => {
    const markup = await screen({ add: true });
    expect(viewOf(markup)).toBe("answering");
    expect(searchBoxes(markup)).toHaveLength(1);
  });

  it("shows the blank CD and the error line when the answers can't be loaded", async () => {
    othersHaveAnswered({ error: { code: "XX000", message: "the database is down" } });
    const markup = await screen();
    expect(viewOf(markup)).toBe("answer");
    expect(part(markup, "add-yours")).toHaveLength(1);
    expect(words(markup)).toContain(UNLOADED);
  });
});

describe("the address, both over a page and directly", () => {
  const PAGES = { "over a page": MixOverPage, directly: MixPage };
  const open = (page: (props: never) => ReactNode, search: Record<string, string | string[]>) =>
    markupOf(createElement(page as never, { params: Promise.resolve({}), searchParams: Promise.resolve(search) } as never));

  it("opens the search with ?add=1, and the rack with no value or any other", async () => {
    for (const [how, page] of Object.entries(PAGES)) {
      expect(viewOf(await open(page, { add: "1" })), how).toBe("answering");
      for (const search of [{}, { add: "0" }, { add: "true" }, { add: "" }] as Record<string, string>[]) {
        const markup = await open(page, search);
        expect(viewOf(markup), `${how}, ${JSON.stringify(search)}`).toBe("answer");
        expect(part(markup, "rack"), `${how}, ${JSON.stringify(search)}`).toHaveLength(1);
      }
    }
  });

  it("opens the player with ?person=, even with ?add=1 as well", async () => {
    for (const [how, page] of Object.entries(PAGES)) {
      for (const search of [{ person: SAM }, { person: SAM, add: "1" }] as Record<string, string>[]) {
        expect(story(await open(page, search)), `${how}, ${JSON.stringify(search)}`).toEqual({ place: "Answer 1 of 2", name: "Sam" });
      }
    }
  });
});
