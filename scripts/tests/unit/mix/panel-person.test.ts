// Opening the Midweek Mix pop-out at one person's answer (MixPanel's `person`,
// from /mix?person=…, as the Feed's story bar links): the stories start at
// their answer, in rack order, when it can be seen; otherwise the pop-out
// opens as usual. Also playQueueAt in src/features/mix/rack.ts.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LoadedMix } from "@/features/mix/load";
import type { LoadedRack } from "@/features/mix/load-rack";
import { MixPanel } from "@/features/mix/panel";
import { buildRack, playQueueAt, type RackAnswer } from "@/features/mix/rack";
import { answerRow, SATURDAY_MORNING, PROMPT, WEDNESDAY_NOON } from "./answer-kit";
import { at, ids, rackAnswer } from "./rack-kit";
import { testUser } from "../support/user";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement("a", { href, ...rest }, children),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, back() {}, forward() {}, prefetch() {} }),
  usePathname: () => "/mix",
  useSearchParams: () => new URLSearchParams(),
}));

const YOU = { id: testUser.id, name: "Test Person", photo: null };

// Sam and Riley chose the same song (one CD); Alex another; you a third.
const SAM = rackAnswer("sam", { userId: "user-sam", name: "Sam", trackId: "T-SHARED", createdAt: at(2) });
const RILEY = rackAnswer("riley", { userId: "user-riley", name: "Riley", trackId: "T-SHARED", createdAt: at(3) });
const ALEX = rackAnswer("alex", { userId: "user-alex", name: "Alex", trackId: "T-OTHER", createdAt: at(1), viewed: true });
const YOURS = rackAnswer("you", { userId: testUser.id, name: "Test Person", trackId: "T-MINE", createdAt: at(4), mine: true });
const FULL = [SAM, RILEY, ALEX, YOURS];

const rackOf = (answers: RackAnswer[]): LoadedRack => ({ status: "ready", answers, comments: [], likes: [], you: YOU, now: WEDNESDAY_NOON });

type Ready = Extract<LoadedMix, { status: "ready" }>;
const ready = (changes: Partial<Ready> = {}): LoadedMix => ({
  status: "ready",
  prompt: PROMPT,
  answer: null,
  answerers: [],
  now: WEDNESDAY_NOON,
  ...changes,
});

const render = (mix: LoadedMix, rack: LoadedRack | undefined, person: string | null) =>
  renderToStaticMarkup(createElement(MixPanel, { mix, rack, person }));

// "Answer 3 of 4" and whose answer it is, if the stories are showing.
function story(markup: string): { place: string; name: string } | null {
  if (!markup.includes('data-part="player"')) return null;
  const place = markup.match(/aria-label="(Answer \d+ of \d+)"/)?.[1] ?? "";
  const name = markup.match(/<span class="font-semibold">([^<]*)<\/span>/)?.[1] ?? "";
  return { place, name };
}

describe("playQueueAt", () => {
  it("is every answer in rack order, starting at that person's, even inside a stacked CD", () => {
    const cds = buildRack(FULL);
    const all = cds.flatMap((cd) => cd.answers);
    expect(ids(all)).toEqual(["you", "sam", "riley", "alex"]);
    expect(playQueueAt(cds, "user-riley")).toEqual({ queue: all, start: 2 });
    expect(playQueueAt(cds, testUser.id)).toEqual({ queue: all, start: 0 });
  });

  it("is null for someone with no answer here", () => {
    expect(playQueueAt(buildRack(FULL), "user-nobody")).toBeNull();
    expect(playQueueAt([], "user-sam")).toBeNull();
  });
});

describe("MixPanel opened at a person", () => {
  it("once you've answered, opens the stories at their answer, with the whole rack queued", () => {
    expect(story(render(ready({ answer: answerRow() }), rackOf(FULL), "user-riley"))).toEqual({
      place: "Answer 3 of 4",
      name: "Riley",
    });
  });

  it("opens at your own answer for your user ID", () => {
    expect(story(render(ready({ answer: answerRow() }), rackOf(FULL), testUser.id))).toEqual({
      place: "Answer 1 of 4",
      name: "You",
    });
  });

  it("once it has closed, opens the stories at them even if you didn't answer", () => {
    const theirs = [SAM, RILEY, ALEX];
    expect(story(render(ready({ now: SATURDAY_MORNING }), rackOf(theirs), "user-alex"))).toEqual({
      place: "Answer 3 of 3",
      name: "Alex",
    });
  });

  it("without a person, opens at the rack as before", () => {
    const markup = render(ready({ answer: answerRow() }), rackOf(FULL), null);
    expect(story(markup)).toBeNull();
    expect(markup).toContain('data-part="rack"');
  });

  it("opens at the rack when that person has no answer you can see", () => {
    const markup = render(ready({ answer: answerRow() }), rackOf(FULL), "user-nobody");
    expect(story(markup)).toBeNull();
    expect(markup).toContain('data-part="rack"');
  });

  it("opens answering while it's open and you haven't answered, whoever was tapped", () => {
    const markup = render(ready(), undefined, "user-sam");
    expect(story(markup)).toBeNull();
    expect(markup).toContain('data-view="answer"');
  });

  it("opens at the rack's error line when the answers couldn't be loaded", () => {
    const markup = render(ready({ answer: answerRow() }), { status: "error" }, "user-sam");
    expect(story(markup)).toBeNull();
    expect(markup).toContain("Couldn’t load the answers.");
  });
});
