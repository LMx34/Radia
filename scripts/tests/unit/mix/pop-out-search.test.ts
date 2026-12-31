// Choosing your song in the Midweek Mix pop-out: the search, the caption and
// Submit, what's kept while you look at the rack, what steps aside on a phone
// while you search, and where the message shows when an answer isn't saved.
// The pop-out is drawn by the real React in a pretend page (./pop-out.ts).
import { describe, expect, it } from "vitest";
import { CLOSES, DEJA_VU, type Mix, openMix, ROYALS, SAM, sent, submitted, TEAM, VAMPIRE, waiting, YOURS } from "./pop-out";
import { answerRow, PROMPT } from "./answer-kit";
import { device, resized, sounds, valueOf } from "./page-dom";
import { ALREADY_ANSWERED, MIX_CLOSED } from "@/features/mix/messages";

const SUBMIT = "Submit · this one’s final";
const SAVING = "One moment…";
const NOT_SAVED = "We couldn’t save your answer. Please try again.";

const isDisabled = (mix: Mix) => mix.submit().hasAttribute("disabled");

// The search with "vampire" chosen.
async function withSong(given: Parameters<typeof openMix>[0] = {}) {
  const mix = await openMix({ add: true, ...given });
  await mix.search("olivia");
  await mix.tap(mix.result(VAMPIRE));
  return mix;
}

describe("Submit", () => {
  it("is disabled until a song is chosen, whatever the caption", async () => {
    const mix = await openMix({ add: true });
    expect(mix.wordsOf(mix.submit())).toBe(SUBMIT);
    expect(isDisabled(mix)).toBe(true);
    await mix.write(mix.captionBox(), "Because");
    await mix.search("olivia");
    expect(isDisabled(mix)).toBe(true);
    await mix.tap(mix.result(VAMPIRE));
    expect(isDisabled(mix)).toBe(false);
  });

  it("sends the prompt, the chosen song and the caption, as typed", async () => {
    const mix = await withSong();
    await mix.write(mix.captionBox(), "Windows  down 🎧");
    await mix.tap(mix.submit());
    expect(submitted).toHaveBeenCalledTimes(1);
    expect(sent(submitted.mock.calls[0][1])).toEqual({ promptId: PROMPT.id, trackId: VAMPIRE.id, caption: "Windows  down 🎧" });
  });

  it("sends the last song chosen, and an empty caption when there's none", async () => {
    const mix = await withSong();
    await mix.tap(mix.result(DEJA_VU));
    await mix.tap(mix.submit());
    expect(sent(submitted.mock.calls[0][1])).toEqual({ promptId: PROMPT.id, trackId: DEJA_VU.id, caption: "" });
  });

  it("says “One moment…” and can't be tapped again while saving", async () => {
    const save = waiting<{ error?: string }>();
    submitted.mockReturnValue(save.promise);
    const mix = await withSong();
    await mix.tap(mix.submit());
    expect(mix.wordsOf(mix.submit())).toBe(SAVING);
    expect(isDisabled(mix)).toBe(true);
    await mix.tap(mix.submit());
    expect(submitted).toHaveBeenCalledTimes(1);
    await save.finish({ error: NOT_SAVED });
    expect(mix.wordsOf(mix.submit())).toBe(SUBMIT);
    expect(isDisabled(mix)).toBe(false);
  });
});

describe("the chosen song", () => {
  it("is the one marked in the results", async () => {
    const mix = await openMix({ add: true });
    await mix.search("olivia");
    expect(mix.chosen()).toEqual([]);
    await mix.tap(mix.result(VAMPIRE));
    expect(mix.chosen()).toEqual([expect.stringContaining("vampire")]);
    await mix.tap(mix.result(DEJA_VU));
    expect(mix.chosen()).toEqual([expect.stringContaining("deja vu")]);
  });

  it("is cleared by a new search, or by clearing the box", async () => {
    const mix = await withSong();
    await mix.search("lorde");
    expect(mix.results()).toEqual([expect.stringContaining("Royals"), expect.stringContaining("Team")]);
    expect(mix.chosen()).toEqual([]);
    expect(isDisabled(mix)).toBe(true);
    await mix.tap(mix.result(ROYALS));
    expect(isDisabled(mix)).toBe(false);
    await mix.tap(mix.button("Clear search"));
    expect(isDisabled(mix)).toBe(true);
    expect(mix.results()).toEqual([]);
  });
});

describe("the caption's count", () => {
  it.each([
    ["nothing", "", 0],
    ["an emoji as one", "🎧🎧", 2],
    ["spaces and line breaks as they'll be saved", "  one \n\n two  ", 7],
    ["only spaces as nothing", "   ", 0],
  ])("counts %s", async (_what, typed, count) => {
    const mix = await openMix({ add: true });
    await mix.write(mix.captionBox(), typed);
    expect(mix.count().text).toBe(`${count} / 150`);
  });

  it("turns rose past 150, not at it, and Submit stays as it was", async () => {
    const mix = await withSong();
    await mix.write(mix.captionBox(), "🎧".repeat(150));
    expect(mix.count()).toEqual({ text: "150 / 150", rose: false });
    await mix.write(mix.captionBox(), "🎧".repeat(151));
    expect(mix.count()).toEqual({ text: "151 / 150", rose: true });
    expect(isDisabled(mix)).toBe(false);
  });
});

describe("going back to the rack and returning", () => {
  it("keeps the search, the chosen song and the caption, by way of the stories too", async () => {
    const mix = await withSong();
    await mix.write(mix.captionBox(), "Half a thought");
    await mix.back();
    expect(mix.isSearching()).toBe(false);
    expect(mix.hasRack()).toBe(true);
    await mix.tap(mix.cd("Sam"));
    expect(mix.story()).toBe("Sam, 1 of 3");
    await mix.back();
    await mix.tap(mix.addYours());
    expect(valueOf(mix.searchBox())).toBe("olivia");
    expect(mix.results()).toHaveLength(2);
    expect(mix.chosen()).toEqual([expect.stringContaining("vampire")]);
    expect(valueOf(mix.captionBox())).toBe("Half a thought");
    await mix.tap(mix.submit());
    expect(sent(submitted.mock.calls[0][1])).toEqual({ promptId: PROMPT.id, trackId: VAMPIRE.id, caption: "Half a thought" });
  });

  it("stops a preview playing in the results, and takes the results away while hidden", async () => {
    const playing = () => sounds.filter((one) => !one.paused).length;
    const mix = await openMix({ add: true });
    await mix.search("olivia");
    await mix.tap(mix.button("Play a 30-second preview of vampire by Olivia Rodrigo"));
    expect(playing()).toBe(1);
    await mix.back();
    expect(playing()).toBe(0);
    expect(mix.root.querySelectorAll("li button[aria-pressed]").length).toBe(0);
  });
});

describe("making room on a phone while you search", () => {
  const phone = async (given: Parameters<typeof openMix>[0] = {}) => {
    device.touch = true;
    return openMix({ add: true, ...given });
  };
  // What's beside the search: the prompt above, the caption and Submit below.
  const beside = (mix: Mix) => [mix.has('[data-part="prompt"]') && "prompt", mix.has("form") && "caption"].filter(Boolean);
  const BOTH = ["prompt", "caption"];

  it("starts when the box has the keyboard, not before", async () => {
    const mix = await phone();
    expect(beside(mix)).toEqual(BOTH);
    await mix.focus(mix.searchBox());
    expect(beside(mix)).toEqual([]);
  });

  it("ends as soon as a song is chosen, which puts the keyboard away", async () => {
    const mix = await phone();
    await mix.focus(mix.searchBox());
    await mix.search("olivia");
    expect(beside(mix)).toEqual([]);
    await mix.tap(mix.result(VAMPIRE), { keepsFocus: true });
    expect(beside(mix)).toEqual(BOTH);
    expect(mix.hasFocus(mix.searchBox())).toBe(false);
  });

  it("carries on when the keyboard goes with words typed but no song chosen", async () => {
    const mix = await phone();
    await mix.focus(mix.searchBox());
    await mix.search("olivia");
    await mix.blur();
    await mix.wait(1000);
    expect(beside(mix)).toEqual([]);
    await mix.tap(mix.result(VAMPIRE));
    expect(beside(mix)).toEqual(BOTH);
  });

  it("ends when the keyboard goes with nothing typed", async () => {
    const mix = await phone();
    await mix.focus(mix.searchBox());
    await mix.blur();
    expect(beside(mix)).toEqual(BOTH);
  });

  it("ends a moment (300ms) after the keyboard goes when a song is still chosen from before", async () => {
    const mix = await phone();
    await mix.focus(mix.searchBox());
    await mix.search("olivia");
    await mix.tap(mix.result(VAMPIRE));
    await mix.focus(mix.searchBox());
    expect(beside(mix)).toEqual([]);
    await mix.blur();
    await mix.wait(299);
    expect(beside(mix)).toEqual([]);
    await mix.wait(1);
    expect(beside(mix)).toEqual(BOTH);
  });

  it("forgets that moment when you go back to the box before it's over", async () => {
    const mix = await phone();
    await mix.focus(mix.searchBox());
    await mix.search("olivia");
    await mix.tap(mix.result(VAMPIRE));
    await mix.focus(mix.searchBox());
    await mix.blur();
    await mix.wait(100);
    await mix.focus(mix.searchBox());
    await mix.wait(100);
    await mix.blur();
    await mix.wait(299);
    expect(beside(mix), "300ms after the first time").toEqual([]);
    await mix.wait(1);
    expect(beside(mix)).toEqual(BOTH);
  });

  it("forgets it for good, however long you stay in the box", async () => {
    const mix = await phone();
    await mix.focus(mix.searchBox());
    await mix.search("olivia");
    await mix.tap(mix.result(VAMPIRE));
    await mix.focus(mix.searchBox());
    await mix.blur();
    await mix.wait(100);
    await mix.focus(mix.searchBox());
    await mix.wait(1000);
    await mix.blur();
    await mix.wait(299);
    expect(beside(mix)).toEqual([]);
    await mix.wait(1);
    expect(beside(mix)).toEqual(BOTH);
  });

  it("starts the list from the top, and keeps the chosen song in view once things come back or the room changes", async () => {
    const mix = await phone();
    const scroller = mix.scroller();
    scroller.scrollTop = 200;
    await mix.focus(mix.searchBox());
    expect(scroller.scrollTop).toBe(0);
    await mix.search("olivia");
    // A result half under the caption, once that's back: 8px is left below it.
    scroller.box = { left: 0, top: 0, width: 390, height: 400 };
    mix.result(DEJA_VU).box = { left: 0, top: 380, width: 390, height: 64 };
    await mix.tap(mix.result(DEJA_VU));
    expect(scroller.scrollTop).toBe(52);
    scroller.scrollTop = 0;
    resized(scroller);
    expect(scroller.scrollTop).toBe(52);
  });

  it("never happens on a computer: nothing moves", async () => {
    const mix = await openMix({ add: true });
    const scroller = mix.scroller();
    scroller.scrollTop = 200;
    await mix.focus(mix.searchBox());
    expect(beside(mix)).toEqual(BOTH);
    await mix.search("lorde");
    expect(beside(mix)).toEqual(BOTH);
    scroller.box = { left: 0, top: 0, width: 390, height: 400 };
    mix.result(TEAM).box = { left: 0, top: 380, width: 390, height: 64 };
    await mix.tap(mix.result(TEAM));
    expect(beside(mix)).toEqual(BOTH);
    resized(scroller);
    expect(scroller.scrollTop).toBe(200);
  });
});

describe("when an answer isn't saved", () => {
  it.each([NOT_SAVED, MIX_CLOSED, ALREADY_ANSWERED])("while it's still open, the search and the rack both say “%s”", async (error) => {
    submitted.mockResolvedValue({ error });
    const mix = await withSong();
    await mix.write(mix.captionBox(), "Kept");
    expect(mix.formMessage()).toBe("");
    await mix.tap(mix.submit());
    expect(mix.view()).toBe("answering");
    expect(mix.formMessage()).toBe(error);
    expect(valueOf(mix.captionBox())).toBe("Kept");
    expect(mix.chosen()).toHaveLength(1);
    await mix.back();
    expect(mix.alerts()).toEqual([error]);
  });

  it("says so on the rack if you went back while it was being saved", async () => {
    const save = waiting<{ error?: string }>();
    submitted.mockReturnValue(save.promise);
    const mix = await withSong();
    await mix.tap(mix.submit());
    await mix.back();
    expect(mix.alerts()).toEqual([]);
    await save.finish({ error: NOT_SAVED });
    expect(mix.alerts()).toEqual([NOT_SAVED]);
  });

  it("says it has closed on “You missed this one.”", async () => {
    const save = waiting<{ error?: string }>();
    submitted.mockReturnValue(save.promise);
    const mix = await withSong({ now: CLOSES - 3000 });
    await mix.tap(mix.submit());
    await mix.wait(4000);
    await save.finish({ error: MIX_CLOSED });
    expect(mix.view()).toBe("missed");
    expect(mix.alerts()).toEqual([MIX_CLOSED]);
  });

  it("says you've already answered on your answer", async () => {
    const save = waiting<{ error?: string }>();
    submitted.mockReturnValue(save.promise);
    const mix = await withSong();
    await mix.tap(mix.submit());
    await mix.refresh({ answer: answerRow(), answers: [YOURS, SAM] });
    await save.finish({ error: ALREADY_ANSWERED });
    expect(mix.view()).toBe("answered");
    expect(mix.alerts()).toEqual([ALREADY_ANSWERED]);
  });

  it.each([NOT_SAVED, ALREADY_ANSWERED])("doesn't carry “%s” over to “You missed this one.”", async (error) => {
    submitted.mockResolvedValue({ error });
    const mix = await withSong({ now: CLOSES - 3000 });
    await mix.tap(mix.submit());
    expect(mix.formMessage()).toBe(error);
    await mix.wait(4000);
    expect(mix.view()).toBe("missed");
    expect(mix.words()).not.toContain(error);
  });

  it.each([NOT_SAVED, MIX_CLOSED])("doesn't carry “%s” over to your answer", async (error) => {
    submitted.mockResolvedValue({ error });
    const mix = await withSong();
    await mix.tap(mix.submit());
    expect(mix.formMessage()).toBe(error);
    await mix.refresh({ answer: answerRow(), answers: [YOURS, SAM] });
    expect(mix.view()).toBe("answered");
    expect(mix.words()).not.toContain(error);
  });
});
