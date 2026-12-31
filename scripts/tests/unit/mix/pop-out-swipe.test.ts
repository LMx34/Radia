// What the Midweek Mix's views tell the pop-out about swiping down: which
// part scrolls (data-pull-scroll: pulling down from its top closes the
// pop-out), and whether there's anything worth keeping (data-keep-open: then
// it doesn't). The pop-out is drawn by the real React in a pretend page
// (./pop-out.ts); swiping itself is in ./story-layout.test.ts.
import { describe, expect, it } from "vitest";
import { type Mix, openMix, SAM, VAMPIRE, YOURS } from "./pop-out";
import { answerRow, SATURDAY_MORNING } from "./answer-kit";
import { storage } from "./page-dom";

const ANSWERED = { answer: answerRow(), answers: [YOURS, SAM] };
const DANCE = { id: "3o7TKtnuHOHHUjR38Y", title: "Dance Party GIF", width: 480, height: 270 };

// Whether the part that scrolls, and the view around it, say to keep it open.
const keeps = (mix: Mix) => ({
  scroller: mix.scroller().hasAttribute("data-keep-open"),
  view: mix.panel().hasAttribute("data-keep-open"),
});
const NOTHING = { scroller: false, view: false };

describe("the part that scrolls", () => {
  it.each([
    ["couldn't load", { mix: { status: "error" } }],
    ["no prompt yet", { mix: { status: "empty" } }],
    ["the rack", {}],
    ["the song search", { add: true }],
    ["your answer", ANSWERED],
    ["you missed it", { now: SATURDAY_MORNING }],
    ["the stories", { person: SAM.userId }],
  ] as const)("%s: is marked, once, with nothing to keep at first", async (_view, given) => {
    const mix = await openMix(given as Parameters<typeof openMix>[0]);
    expect(mix.scroller().classes).toContain("overflow-y-auto");
    expect(keeps(mix)).toEqual(NOTHING);
  });
});

describe("an answer you've started", () => {
  it.each([
    ["a search", (mix: Mix) => mix.write(mix.searchBox(), "o"), (mix: Mix) => mix.tap(mix.button("Clear search"))],
    ["a caption", (mix: Mix) => mix.write(mix.captionBox(), "Because"), (mix: Mix) => mix.write(mix.captionBox(), "")],
  ])("is kept once there's %s, until it's gone", async (_what, begin, clear) => {
    const mix = await openMix({ add: true });
    await begin(mix);
    expect(keeps(mix)).toEqual({ scroller: true, view: true });
    await clear(mix);
    expect(keeps(mix)).toEqual(NOTHING);
  });

  it("is kept with a song chosen", async () => {
    const mix = await openMix({ add: true });
    await mix.search("olivia");
    await mix.tap(mix.result(VAMPIRE));
    expect(keeps(mix)).toEqual({ scroller: true, view: true });
  });

  it("isn't anything if it's only spaces", async () => {
    const mix = await openMix({ add: true });
    await mix.write(mix.searchBox(), "  ");
    await mix.write(mix.captionBox(), " \n ");
    expect(keeps(mix)).toEqual(NOTHING);
  });

  it("is still kept by the view behind the rack and the stories, not by their own scrolling part", async () => {
    const mix = await openMix({ add: true });
    await mix.write(mix.captionBox(), "Because");
    await mix.back();
    expect(keeps(mix)).toEqual({ scroller: false, view: true });
    await mix.tap(mix.cd("Sam"));
    expect(keeps(mix)).toEqual({ scroller: false, view: true });
  });
});

describe("your caption", () => {
  it("is kept while it's being edited, changed or not", async () => {
    const mix = await openMix(ANSWERED);
    await mix.tap(mix.button("Edit caption"));
    expect(keeps(mix)).toEqual({ scroller: true, view: false });
    await mix.tap(mix.button("Cancel"));
    expect(keeps(mix)).toEqual(NOTHING);
  });
});

describe("a comment you're writing in a story", () => {
  it("is kept once it has words, not only spaces, and only on its own answer", async () => {
    const mix = await openMix({ person: SAM.userId });
    await mix.write(mix.commentBox(), "  ");
    expect(keeps(mix)).toEqual(NOTHING);
    await mix.write(mix.commentBox(), "Such a tune");
    expect(keeps(mix)).toEqual({ scroller: true, view: false });
    await mix.key("ArrowRight");
    expect(mix.story()).toBe("Riley, 2 of 3");
    expect(keeps(mix)).toEqual(NOTHING);
    await mix.key("ArrowLeft");
    expect(keeps(mix)).toEqual({ scroller: true, view: false });
  });

  it("is kept with only a GIF, until that's taken off", async () => {
    storage.setItem("radia:recent-gifs", JSON.stringify([DANCE]));
    const mix = await openMix({ person: SAM.userId });
    await mix.tap(mix.button("Add a GIF"));
    await mix.tap(mix.button("Recent"));
    await mix.tap(mix.button(DANCE.title));
    expect(mix.has('[data-part="gif-attached"]')).toBe(true);
    expect(keeps(mix)).toEqual({ scroller: true, view: false });
    await mix.tap(mix.button("Remove GIF"));
    expect(keeps(mix)).toEqual(NOTHING);
  });
});
