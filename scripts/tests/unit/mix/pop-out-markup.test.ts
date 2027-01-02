// What the Midweek Mix pop-out draws for set answers, view by view, and what
// the Sunday picker's confirm screen draws, compared with the outlines in
// ./expected, taken before the pop-out's two big files were split up. An
// outline has one element a line, with its classes as a set and its
// attributes in alphabetical order (see ../reactions/markup.ts). What's in
// each comment is left out (see ../reactions/mix-comments.test.ts).
import { readFileSync } from "node:fs";
import { createElement, type ComponentProps } from "react";
import { describe, expect, it } from "vitest";
import {
  ALEX,
  captionSaved,
  CLOSES,
  comment,
  DEJA_VU,
  like,
  openMix,
  RILEY,
  SAM,
  show,
  sound,
  submitted,
  VAMPIRE,
  waiting,
  YOU,
  YOURS,
} from "./pop-out";
import { answerRow, SATURDAY_MORNING, songData } from "./answer-kit";
import { device, type PageElement } from "./page-dom";
import { ALREADY_ANSWERED, MIX_CLOSED } from "@/features/mix/messages";
import { ConfirmSong } from "@/features/pick/confirm";
import { outlineOf, withoutPeople } from "../reactions/markup";

function expectMarkup(name: string, element: PageElement) {
  const file = new URL(`./expected/${name}.txt`, import.meta.url);
  const drawn = outlineOf({ tag: "", attributes: {}, children: [withoutPeople(element.outline())] });
  expect(drawn).toBe(readFileSync(file, "utf8").replaceAll("\r\n", "\n").trimEnd());
}

type Given = Parameters<typeof openMix>[0];
const NOT_SAVED = "We couldn’t save your answer. Please try again.";
const ANSWERED: Given = { answer: answerRow(), answers: [YOURS, SAM, { ...RILEY, viewed: true }] };
// Sam's has two comments, one with a reply, and Riley's one; both have likes.
const TALK = {
  comments: [
    comment("c-1", SAM, "Alex", "What a tune", 5),
    comment("c-2", SAM, "Riley", "No shot you picked this\nagain", 6),
    comment("c-3", SAM, "Sam", "Always", 7, "c-2"),
    comment("c-4", RILEY, "Sam", "Classic", 8),
    comment("c-5", YOURS, "Sam", "Love it", 9),
  ],
  likes: [like(SAM, "Alex", 9), like(SAM, "Riley", 8), like(RILEY, "Sam", 7), like(YOURS, "Sam", 6)],
};

describe("each view of the pop-out", () => {
  const VIEWS: [name: string, what: string, given: Given][] = [
    ["mix-error", "when it couldn't load", { mix: { status: "error" } }],
    ["mix-empty", "with no prompt yet", { mix: { status: "empty" } }],
    ["mix-rack", "on the rack before you've answered", {}],
    ["mix-rack-nobody", "on the rack with only the blank CD", { answers: [] }],
    ["mix-rack-unloaded", "when the rack couldn't be loaded before you've answered", { answers: "error" }],
    ["mix-answered", "on your answer", ANSWERED],
    ["mix-answered-alone", "on your answer, without a caption or anyone else's, for an explicit song", {
      answer: answerRow({ caption: null, music: songData({ explicit: true }) }),
      answers: [YOURS],
    }],
    ["mix-answered-unloaded", "on your answer once closed, when the rack couldn't be loaded", {
      answer: answerRow(),
      answers: "error",
      now: SATURDAY_MORNING,
    }],
    ["mix-answered-no-rack", "on your answer without a rack", { answer: answerRow(), answers: null }],
    ["mix-missed", "when you missed it", { now: SATURDAY_MORNING }],
    ["mix-missed-nobody", "when everyone missed it", { now: SATURDAY_MORNING, answers: [] }],
    ["mix-missed-unloaded", "when you missed it and the rack couldn't be loaded", { now: SATURDAY_MORNING, answers: "error" }],
    ["mix-missed-no-rack", "when you missed it, without a rack", { now: SATURDAY_MORNING, answers: null }],
    ["mix-search", "on the song search", { add: true }],
  ];
  it.each(VIEWS)("%s: is unchanged %s", async (name, _what, given) => {
    expectMarkup(name, (await openMix(given)).panel());
  });
});

describe("the song search", () => {
  it("is unchanged with a song chosen, a caption too long and a message", async () => {
    submitted.mockResolvedValue({ error: NOT_SAVED });
    const mix = await openMix({ add: true });
    await mix.search("olivia");
    await mix.tap(mix.result(VAMPIRE));
    await mix.write(mix.captionBox(), "ha".repeat(80));
    await mix.tap(mix.submit());
    expectMarkup("mix-search-message", mix.panel());
  });

  it("is unchanged while an answer is being saved", async () => {
    submitted.mockReturnValue(waiting<object>().promise);
    const mix = await openMix({ add: true });
    await mix.search("olivia");
    await mix.tap(mix.result(VAMPIRE));
    await mix.tap(mix.submit());
    expectMarkup("mix-search-saving", mix.panel());
  });

  it("is unchanged on a phone while the rest steps aside", async () => {
    device.touch = true;
    const mix = await openMix({ add: true });
    await mix.focus(mix.searchBox());
    await mix.search("olivia");
    expectMarkup("mix-search-phone", mix.panel());
  });

  it("is unchanged kept behind the rack, with its message there", async () => {
    submitted.mockResolvedValue({ error: NOT_SAVED });
    const mix = await openMix({ add: true });
    await mix.search("olivia");
    await mix.tap(mix.result(VAMPIRE));
    await mix.tap(mix.submit());
    await mix.back();
    expectMarkup("mix-rack-message", mix.panel());
  });
});

describe("an answer that wasn't saved, once the view has moved on", () => {
  const sendVampire = async (given: Given) => {
    const mix = await openMix({ add: true, ...given });
    await mix.search("olivia");
    await mix.tap(mix.result(VAMPIRE));
    await mix.tap(mix.submit());
    return mix;
  };

  it("is unchanged when it has closed", async () => {
    submitted.mockResolvedValue({ error: MIX_CLOSED });
    const mix = await sendVampire({ now: CLOSES - 3000 });
    await mix.wait(4000);
    expectMarkup("mix-missed-message", mix.panel());
  });

  it("is unchanged when you'd already answered", async () => {
    submitted.mockResolvedValue({ error: ALREADY_ANSWERED });
    const mix = await sendVampire({});
    await mix.refresh(ANSWERED);
    expectMarkup("mix-answered-message", mix.panel());
  });
});

describe("editing your caption", () => {
  it("is unchanged as it opens", async () => {
    const mix = await openMix(ANSWERED);
    await mix.tap(mix.button("Edit caption"));
    expectMarkup("mix-caption", mix.panel());
  });

  it("is unchanged with a caption too long and a message", async () => {
    captionSaved.mockResolvedValue({ error: "We couldn’t save your caption. Please try again." });
    const mix = await openMix(ANSWERED);
    await mix.tap(mix.button("Edit caption"));
    await mix.write(mix.captionBox(), "ha".repeat(80));
    await mix.tap(mix.button("Save caption"));
    expectMarkup("mix-caption-message", mix.panel());
  });

  it("is unchanged while it's being saved", async () => {
    captionSaved.mockReturnValue(waiting<object>().promise);
    const mix = await openMix(ANSWERED);
    await mix.tap(mix.button("Edit caption"));
    await mix.tap(mix.button("Save caption"));
    expectMarkup("mix-caption-saving", mix.panel());
  });
});

describe("a story", () => {
  const STORIES: [name: string, what: string, given: Given][] = [
    ["mix-story-first", "on the first answer, with a preview, a caption, comments and likes", { ...TALK, person: SAM.userId }],
    ["mix-story-middle", "on a middle answer, with one comment", { ...TALK, person: RILEY.userId }],
    ["mix-story-last", "on the last answer, with no comments or likes", { ...TALK, person: ALEX.userId }],
    ["mix-story-only", "on the only answer", { answers: [SAM], person: SAM.userId }],
    ["mix-story-yours", "on your own answer", { ...ANSWERED, ...TALK, person: YOU.id }],
    ["mix-story-bare", "without a preview, a caption, a cover or a Spotify link", {
      person: RILEY.userId,
      details: { [RILEY.id]: { previewSources: [], caption: null, spotifyUrl: "" } },
    }],
  ];
  it.each(STORIES)("%s: is unchanged %s", async (name, _what, given) => {
    expectMarkup(name, (await openMix(given)).panel());
  });

  it("is unchanged while its preview plays, muted, a quarter of the way through", async () => {
    const mix = await openMix({ person: SAM.userId });
    await sound.mutes();
    await sound.plays(0.25);
    expectMarkup("mix-story-playing", mix.panel());
  });

  it("is unchanged once its preview has stopped", async () => {
    const mix = await openMix({ person: SAM.userId });
    await sound.stops();
    expectMarkup("mix-story-stopped", mix.panel());
  });
});

describe("the Sunday picker's confirm screen", () => {
  const confirm = (changes: Partial<ComponentProps<typeof ConfirmSong>> = {}) =>
    show(() =>
      createElement(ConfirmSong, { track: VAMPIRE, revealLabel: "Sunday at 1pm", pending: false, formAction: () => {}, onBack: () => {}, ...changes }),
    );
  const screenOf = (screen: Awaited<ReturnType<typeof confirm>>) => screen.root.childNodes[0] as PageElement;

  it("is unchanged with no caption", async () => {
    expectMarkup("confirm", screenOf(await confirm()));
  });

  it("is unchanged with a caption from before, a message and no cover", async () => {
    const screen = await confirm({ track: DEJA_VU, initialCaption: "On repeat 🎧", error: "We couldn’t save your pick. Please try again." });
    expectMarkup("confirm-message", screenOf(screen));
  });

  it("is unchanged while saving, with a caption too long", async () => {
    expectMarkup("confirm-saving", screenOf(await confirm({ initialCaption: "ha".repeat(80), pending: true })));
  });

  it("counts the caption as it will be saved, turning rose past 150", async () => {
    const screen = await confirm();
    const count = () => {
      const found = screen.one("#caption-count");
      return [screen.wordsOf(found), found.classes.includes("text-rose-tint-text")];
    };
    expect(count()).toEqual(["0 / 150", false]);
    await screen.write(screen.one("textarea"), "  one \n two 🎧 ");
    expect(count()).toEqual(["9 / 150", false]);
    await screen.write(screen.one("textarea"), "🎧".repeat(150));
    expect(count()).toEqual(["150 / 150", false]);
    await screen.write(screen.one("textarea"), "🎧".repeat(151));
    expect(count()).toEqual(["151 / 150", true]);
  });
});
