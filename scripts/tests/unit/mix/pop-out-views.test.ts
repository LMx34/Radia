// Moving between the views of the Midweek Mix pop-out (MixPanel in
// src/features/mix/panel.tsx): where it opens, the view changing by itself
// when the mix closes, the CDs dealing in once, and what the back arrow does.
// The pop-out is drawn by the real React in a pretend page (./pop-out.ts).
import { describe, expect, it } from "vitest";
import { ALEX, CLOSES, type Mix, openMix, RILEY, SAM, sound, YOURS } from "./pop-out";
import { answerRow, SATURDAY_MORNING } from "./answer-kit";

const MISSED = "You missed this one.";
const CLOSED = "Closed. The next Midweek Mix opens Tuesday.";
const DEADLINE = "Submissions close Friday night 11:59pm";
const ANSWERED = { answer: answerRow(), answers: [YOURS, SAM, RILEY] };

// What's on screen: the stories, the song search or the rack.
const showing = (mix: Mix) => mix.story() ?? (mix.isSearching() ? "search" : mix.hasRack() ? "rack" : "neither");
const dealing = (mix: Mix) => mix.all('[data-part="rack"] li').map((slot) => slot.classes.some((name) => name.includes("rise-in")));

describe("the mix closing while it's on screen", () => {
  it("turns the rack with the blank CD into “You missed this one.”", async () => {
    const mix = await openMix({ now: CLOSES - 3000 });
    await mix.wait(1000);
    expect(mix.view()).toBe("answer");
    expect(mix.words()).toContain(DEADLINE);
    expect(mix.has('[data-part="add-yours"]')).toBe(true);
    await mix.wait(3000);
    expect(mix.view()).toBe("missed");
    expect(mix.words()).toContain(MISSED);
    expect(mix.words()).toContain(CLOSED);
    expect(mix.has('[data-part="add-yours"]')).toBe(false);
    expect(mix.hasRack()).toBe(true);
  });

  it("takes the song search away, whatever was in it", async () => {
    const mix = await openMix({ now: CLOSES - 3000, add: true });
    await mix.write(mix.captionBox(), "Nearly there");
    expect(mix.view()).toBe("answering");
    await mix.wait(4000);
    expect(mix.view()).toBe("missed");
    expect(showing(mix)).toBe("rack");
    expect(mix.words()).toContain(MISSED);
    expect(mix.root.querySelectorAll('textarea[name="caption"]').length).toBe(0);
  });

  it("closes the prompt card above your answer, which stays", async () => {
    const mix = await openMix({ ...ANSWERED, now: CLOSES - 3000 });
    expect(mix.words()).toContain(DEADLINE);
    await mix.wait(4000);
    expect(mix.view()).toBe("answered");
    expect(mix.words()).toContain(CLOSED);
    expect(mix.words()).not.toContain(DEADLINE);
    expect(mix.hasButton("Edit caption")).toBe(true);
  });

  it("leaves you in the stories you're watching", async () => {
    const mix = await openMix({ now: CLOSES - 3000, person: RILEY.userId });
    await mix.wait(4000);
    expect(showing(mix)).toBe("Riley, 2 of 3");
    await mix.back();
    expect(mix.view()).toBe("missed");
    expect(mix.words()).toContain(MISSED);
  });
});

describe("where it opens", () => {
  it("at a person: the stories at their answer, and going back is the rack, even after the page refreshes", async () => {
    const mix = await openMix({ person: RILEY.userId });
    expect(showing(mix)).toBe("Riley, 2 of 3");
    await mix.back();
    expect(showing(mix)).toBe("rack");
    await mix.refresh({});
    expect(showing(mix)).toBe("rack");
  });

  it("at a person whether you've answered or missed it", async () => {
    expect(showing(await openMix({ ...ANSWERED, person: SAM.userId }))).toBe("Sam, 2 of 3");
    expect(showing(await openMix({ now: SATURDAY_MORNING, person: SAM.userId }))).toBe("Sam, 1 of 3");
  });

  it("at the rack for a person with no answer you can see", async () => {
    expect(showing(await openMix({ answers: [SAM, RILEY], person: ALEX.userId }))).toBe("rack");
  });

  it("at the song search for “Add yours”, only while it's open and you haven't answered", async () => {
    expect(showing(await openMix({ add: true }))).toBe("search");
    expect(showing(await openMix({ add: true, answers: "error" })), "answers couldn't be loaded").toBe("search");
    expect(showing(await openMix({ ...ANSWERED, add: true })), "answered").toBe("rack");
    expect(showing(await openMix({ now: SATURDAY_MORNING, add: true })), "closed").toBe("rack");
  });

  it("at the person when it's asked for both", async () => {
    expect(showing(await openMix({ add: true, person: ALEX.userId }))).toBe("Alex, 3 of 3");
  });

  it("at the song search when it's asked for both but the person has no answer you can see", async () => {
    expect(showing(await openMix({ answers: [SAM, RILEY], person: ALEX.userId, add: true }))).toBe("search");
  });

  it("at the rack, or the line saying it couldn't be loaded, otherwise", async () => {
    expect(showing(await openMix())).toBe("rack");
    const unloaded = await openMix({ answers: "error", person: SAM.userId });
    expect(unloaded.story()).toBeNull();
    expect(unloaded.words()).toContain("Couldn’t load the answers. Close the mix and try again.");
  });
});

describe("tapping the rack", () => {
  it("opens the stories at the CD's first answer, or the song search from the blank CD", async () => {
    const mix = await openMix();
    await mix.tap(mix.cd("Riley"));
    expect(showing(mix)).toBe("Riley, 2 of 3");
    await mix.back();
    await mix.tap(mix.addYours());
    expect(showing(mix)).toBe("search");
    expect(mix.view()).toBe("answering");
  });
});

describe("the CDs dealing in", () => {
  it("happens as the rack first shows, the blank CD included, one after another", async () => {
    const mix = await openMix();
    expect(dealing(mix)).toEqual([true, true, true, true]);
    expect(mix.all('[data-part="rack"] li').map((slot) => slot.style.animationDelay)).toEqual(["0ms", "60ms", "120ms", "180ms"]);
  });

  it("doesn't happen again on coming back from the stories or the song search", async () => {
    const stories = await openMix();
    await stories.tap(stories.cd("Sam"));
    await stories.back();
    expect(dealing(stories)).toEqual([false, false, false, false]);
    const search = await openMix();
    await search.tap(search.addYours());
    await search.back();
    expect(dealing(search)).toEqual([false, false, false, false]);
  });

  it("waits for the rack when it opens at a person or the song search, then happens once", async () => {
    for (const opened of [{ person: SAM.userId }, { add: true }]) {
      const mix = await openMix(opened);
      await mix.back();
      expect(dealing(mix), JSON.stringify(opened)).toEqual([true, true, true, true]);
      await mix.tap(mix.cd("Riley"));
      await mix.back();
      expect(dealing(mix), JSON.stringify(opened)).toEqual([false, false, false, false]);
    }
  });
});

describe("the back arrow", () => {
  it("steps from the stories to the rack and stops the sound", async () => {
    const mix = await openMix();
    await mix.tap(mix.cd("Sam"));
    await sound.plays();
    expect(sound.loaded()).not.toEqual([]);
    expect(await mix.back()).toBe(true);
    expect(showing(mix)).toBe("rack");
    expect(sound.loaded()).toEqual([]);
  });

  it("steps from the song search to the rack", async () => {
    const mix = await openMix({ add: true });
    expect(await mix.back()).toBe(true);
    expect(showing(mix)).toBe("rack");
    expect(mix.view()).toBe("answer");
  });

  it("isn't caught on the rack, first or after coming back to it, so the pop-out closes", async () => {
    const mix = await openMix();
    expect(await mix.back()).toBe(false);
    await mix.tap(mix.cd("Sam"));
    await mix.back();
    expect(await mix.back()).toBe(false);
    expect(await (await openMix(ANSWERED)).back()).toBe(false);
    expect(await (await openMix({ now: SATURDAY_MORNING })).back()).toBe(false);
  });

  it("isn't caught when there's no mix to show", async () => {
    expect(await (await openMix({ mix: { status: "error" } })).back()).toBe(false);
    expect(await (await openMix({ mix: { status: "empty" } })).back()).toBe(false);
  });
});

describe("a refresh that can't load the answers", () => {
  it("takes the stories away, with their sound", async () => {
    const mix = await openMix({ person: SAM.userId });
    await sound.plays();
    await mix.refresh({ answers: "error" });
    expect(mix.story()).toBeNull();
    expect(mix.words()).toContain("Couldn’t load the answers. Close the mix and try again.");
    expect(sound.loaded()).toEqual([]);
  });
});
