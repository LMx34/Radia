// Moving through the Midweek Mix's stories in the pop-out: taps, arrows and
// keys (and what they do while you're typing), each answer's preview starting,
// which answers count as viewed and heard, and scrolling to the comments. The
// pop-out is drawn by the real React in a pretend page (./pop-out.ts).
import { describe, expect, it } from "vitest";
import { ALEX, CLOSES, comment, markedViewed, type Mix, openMix, posted, previewOf, RILEY, SAM, sound, waiting, YOURS } from "./pop-out";
import { answerRow, PROMPT, SATURDAY_MORNING } from "./answer-kit";
import { device, valueOf } from "./page-dom";
import { recordMixListen, recordMixOpen } from "./pop-out-stand-ins";

const NEXT = "Next answer";
const PREVIOUS = "Previous answer";
const LAST = "Back to everyone’s answers";

// The stories at Sam (first), Riley or Alex (last).
const at = (person: { userId: string }, given: Parameters<typeof openMix>[0] = {}) => openMix({ person: person.userId, ...given });
const typing = async (mix: Mix, text = "Half a thought") => {
  await mix.focus(mix.commentBox());
  await mix.write(mix.commentBox(), text);
};

describe("moving between stories", () => {
  // Each way of going on and back.
  const WAYS: [how: string, on: (mix: Mix) => Promise<void>, back: (mix: Mix) => Promise<void>][] = [
    ["tapping its right and left halves", (mix) => mix.tapHalf("right"), (mix) => mix.tapHalf("left")],
    ["the arrow keys", (mix) => mix.key("ArrowRight"), (mix) => mix.key("ArrowLeft")],
    [
      "the arrows either side of the cover",
      (mix) => mix.tap(mix.button(mix.hasButton(LAST) ? LAST : NEXT)),
      (mix) => mix.tap(mix.button(PREVIOUS)),
    ],
  ];

  it.each(WAYS)("by %s: on, back, and after the last answer the rack", async (_how, on, back) => {
    const mix = await at(SAM);
    await on(mix);
    expect(mix.story()).toBe("Riley, 2 of 3");
    await back(mix);
    expect(mix.story()).toBe("Sam, 1 of 3");
    await on(mix);
    await on(mix);
    expect(mix.story()).toBe("Alex, 3 of 3");
    await on(mix);
    expect(mix.story()).toBeNull();
    expect(mix.hasRack()).toBe(true);
    expect(sound.loaded()).toEqual([]);
  });

  it.each(WAYS)("by %s: going back from the first answer stays on it", async (_how, _on, back) => {
    const mix = await at(SAM);
    await back(mix);
    expect(mix.story()).toBe("Sam, 1 of 3");
  });

  it("counts the middle of the story as its right half", async () => {
    const mix = await at(SAM);
    await mix.tap(mix.one('[data-part="player"]'), { x: 195 });
    expect(mix.story()).toBe("Riley, 2 of 3");
    await mix.tap(mix.one('[data-part="player"]'), { x: 194 });
    expect(mix.story()).toBe("Sam, 1 of 3");
  });

  it("doesn't happen from a tap on a button or link in the story, or anywhere in the comments", async () => {
    const mix = await at(SAM, { comments: [comment("c-1", SAM, "Alex", "What a tune", 5), comment("c-2", RILEY, "Sam", "Elsewhere", 6)] });
    await sound.plays();
    for (const [what, element] of [
      ["pause", mix.button("Pause the preview of Nightcall by Kavinsky")],
      ["mute", mix.button("Mute previews")],
      ["like", mix.button("Like Sam’s answer")],
      ["Open in Spotify", mix.one('[data-action="spotify"]')],
      ["1 comment", mix.button("1 comment")],
      ["a comment's words", mix.all("[data-comment] p")[0]],
      ["the comments", mix.one('[data-part="comments"]')],
      ["Reply", mix.button("Reply")],
    ] as const) {
      await mix.tap(element);
      expect(mix.story(), what).toBe("Sam, 1 of 3");
    }
  });

  it("puts the keyboard's focus on the pop-out's heading when it leaves the last answer from an arrow", async () => {
    const mix = await at(ALEX);
    await mix.tap(mix.button(LAST));
    expect(mix.story()).toBeNull();
    expect(mix.hasFocus(mix.one("h2[tabindex]"))).toBe(true);
  });

  it("starts each new answer from the top", async () => {
    const mix = await at(SAM);
    mix.scroller().scrollTop = 300;
    await mix.tapHalf("right");
    expect(mix.scroller().scrollTop).toBe(0);
  });
});

describe("while you're typing a comment", () => {
  // The press may take the focus from the box by itself, or leave that to the page.
  it.each([false, true])("a tap on the story only puts the keyboard away (still up after the press: %s)", async (keepsFocus) => {
    const mix = await at(RILEY);
    for (const half of ["right", "left"] as const) {
      await typing(mix);
      await mix.tapHalf(half, { keepsFocus });
      expect(mix.story(), half).toBe("Riley, 2 of 3");
      expect(mix.hasFocus(mix.commentBox()), half).toBe(false);
    }
    expect(valueOf(mix.commentBox())).toBe("Half a thought");
    await mix.tapHalf("right");
    expect(mix.story()).toBe("Alex, 3 of 3");
  });

  it.each([false, true])("an arrow only puts the keyboard away (still up after the press: %s)", async (keepsFocus) => {
    const mix = await at(RILEY);
    for (const arrow of [NEXT, PREVIOUS]) {
      await typing(mix);
      await mix.tap(mix.button(arrow), { keepsFocus });
      expect(mix.story(), arrow).toBe("Riley, 2 of 3");
      expect(mix.hasFocus(mix.commentBox()), arrow).toBe(false);
    }
    await mix.tap(mix.button(NEXT));
    expect(mix.story()).toBe("Alex, 3 of 3");
  });

  it("the arrow keys do nothing", async () => {
    const mix = await at(RILEY);
    await typing(mix);
    await mix.key("ArrowRight");
    await mix.key("ArrowLeft");
    expect(mix.story()).toBe("Riley, 2 of 3");
    expect(mix.hasFocus(mix.commentBox())).toBe(true);
    expect(sound.starts()).toHaveLength(1);
  });
});

describe("each answer's preview", () => {
  it("starts from inside the tap on its CD", async () => {
    const mix = await openMix();
    expect(sound.starts()).toEqual([]);
    await mix.tap(mix.cd("Riley"));
    expect(sound.starts()).toEqual([{ sources: previewOf(RILEY), tapped: true, during: "click" }]);
  });

  it("starts from inside the tap, arrow or key that moves to it, on or back", async () => {
    const mix = await openMix();
    await mix.tap(mix.cd("Sam"));
    await mix.tapHalf("right");
    await mix.tap(mix.button(NEXT));
    await mix.key("ArrowLeft");
    await mix.tapHalf("left");
    await mix.key("ArrowRight");
    await mix.tap(mix.button(PREVIOUS));
    expect(sound.starts()).toEqual(
      ([[SAM, "click"], [RILEY, "click"], [ALEX, "click"], [RILEY, "keydown"], [SAM, "click"], [RILEY, "keydown"], [SAM, "click"]] as const).map(
        ([answer, during]) => ({ sources: previewOf(answer), tapped: true, during }),
      ),
    );
  });

  it("starts once and untimed when the pop-out opens at a person", async () => {
    const mix = await at(RILEY);
    await mix.wait(3000);
    await mix.refresh({});
    expect(sound.starts()).toEqual([{ sources: previewOf(RILEY), tapped: false, during: undefined }]);
    await mix.tapHalf("right");
    expect(sound.starts()[1]).toEqual({ sources: previewOf(ALEX), tapped: true, during: "click" });
  });

  it("starts again from a tap or key going back on the first answer, but not from its dimmed arrow", async () => {
    const mix = await at(SAM);
    await mix.tap(mix.button(PREVIOUS));
    expect(sound.starts()).toHaveLength(1);
    await mix.tapHalf("left");
    await mix.key("ArrowLeft");
    expect(sound.starts().slice(1)).toEqual(["click", "keydown"].map((during) => ({ sources: previewOf(SAM), tapped: true, during })));
  });

  it("is silence for an answer without one", async () => {
    const mix = await at(SAM, { details: { [RILEY.id]: { previewSources: [] } } });
    await sound.plays();
    await mix.tapHalf("right");
    expect(sound.starts().at(-1)?.sources).toEqual([]);
    expect(sound.loaded()).toEqual([]);
    expect(mix.words()).toContain("No preview for this one");
  });

  it("pauses and plays from the button on the cover, and mutes from the one in its corner", async () => {
    const mix = await at(SAM);
    await sound.plays();
    await mix.tap(mix.button("Pause the preview of Nightcall by Kavinsky"));
    await mix.tap(mix.button("Play a 30-second preview of Nightcall by Kavinsky"));
    expect(sound.toggles()).toBe(2);
    await mix.tap(mix.button("Mute previews"));
    await mix.tap(mix.button("Unmute previews"));
    expect(mix.hasButton("Mute previews")).toBe(true);
    expect(sound.starts()).toHaveLength(1);
  });
});

describe("answers you've been shown", () => {
  const states = (mix: Mix) => mix.all('[data-part="cd"]').map((cd) => cd.getAttribute("data-state"));

  it("are each marked as viewed once, however often you come back to them", async () => {
    const mix = await openMix();
    await mix.tap(mix.cd("Sam"));
    await mix.tapHalf("right");
    await mix.tapHalf("left");
    await mix.wait(3000);
    await mix.back();
    await mix.tap(mix.cd("Sam"));
    expect(markedViewed.mock.calls).toEqual([[SAM.id], [RILEY.id]]);
  });

  it("are silver on coming back to the rack, and no longer counted as new", async () => {
    const mix = await openMix();
    expect(states(mix)).toEqual(["new", "new", "new"]);
    expect(mix.words()).toContain("3 answers · 3 new");
    await mix.tap(mix.cd("Sam"));
    await mix.tapHalf("right");
    await mix.back();
    expect(mix.cd("Sam").getAttribute("data-state")).toBe("viewed");
    expect(mix.cd("Riley").getAttribute("data-state")).toBe("viewed");
    expect(mix.cd("Alex").getAttribute("data-state")).toBe("new");
    expect(mix.words()).toContain("3 answers · 1 new");
  });

  it("are silver even if marking them fails", async () => {
    markedViewed.mockRejectedValue(new Error("offline"));
    const mix = await openMix();
    await mix.tap(mix.cd("Sam"));
    await mix.back();
    expect(mix.cd("Sam").getAttribute("data-state")).toBe("viewed");
  });

  it("aren't marked when you'd viewed them before, or when it's your own", async () => {
    const mix = await openMix({ answer: answerRow(), answers: [YOURS, { ...SAM, viewed: true }, RILEY] });
    await mix.tap(mix.cd("You"));
    expect(mix.story()).toBe("You, 1 of 3");
    await mix.tapHalf("right");
    await mix.tapHalf("right");
    expect(mix.wordsOf(mix.one('[data-part="player"]'))).toContain("Sam");
    expect(markedViewed.mock.calls).toEqual([[RILEY.id]]);
    await mix.back();
    expect(mix.cd("You").getAttribute("data-state")).toBe("mine");
  });
});

describe("what's recorded for the admin centre", () => {
  it("counts a preview as heard once it plays, once for each answer shown", async () => {
    const mix = await at(SAM);
    expect(recordMixListen).not.toHaveBeenCalled();
    await sound.plays();
    await sound.plays(0.5);
    await mix.wait(3000);
    expect(recordMixListen.mock.calls).toEqual([[SAM.id]]);
    await mix.tapHalf("right");
    expect(recordMixListen.mock.calls, "Riley's is still loading").toEqual([[SAM.id]]);
    await sound.plays();
    expect(recordMixListen.mock.calls).toEqual([[SAM.id], [RILEY.id]]);
  });

  it("counts opening the pop-out once while the mix is open, however long it's up", async () => {
    const mix = await openMix({ now: CLOSES - 3000 });
    expect(recordMixOpen.mock.calls).toEqual([[PROMPT.id]]);
    await mix.tap(mix.cd("Sam"));
    await mix.back();
    await mix.wait(5000);
    expect(recordMixOpen).toHaveBeenCalledTimes(1);
  });

  it("doesn't count opening it once closed, before the first prompt, or when it can't be loaded", async () => {
    await openMix({ now: SATURDAY_MORNING });
    await openMix({ mix: { status: "empty" } });
    await openMix({ mix: { status: "error" } });
    expect(recordMixOpen).not.toHaveBeenCalled();
  });
});

describe("scrolling to the comments", () => {
  const COMMENTS = [comment("c-1", SAM, "Alex", "What a tune", 5), comment("c-2", SAM, "Riley", "Classic", 6)];
  const last = (mix: Mix) => mix.scroller().scrolls.at(-1);

  it.each([
    ["smoothly", false, "smooth"],
    ["at once when the phone asks for reduced motion", true, "auto"],
  ] as const)("“2 comments” goes to them %s, with the keyboard's focus", async (_how, reducedMotion, behavior) => {
    device.reducedMotion = reducedMotion;
    const mix = await at(SAM, { comments: COMMENTS });
    const comments = mix.one('[data-part="comments"]');
    mix.scroller().box = { left: 0, top: 60, width: 390, height: 700 };
    mix.scroller().scrollTop = 40;
    comments.box = { left: 0, top: 500, width: 390, height: 300 };
    await mix.tap(mix.button("2 comments"));
    expect(last(mix)).toEqual({ top: 480, behavior });
    expect(mix.hasFocus(comments)).toBe(true);
  });

  it.each([
    ["smoothly", false, "smooth"],
    ["at once when the phone asks for reduced motion", true, "auto"],
  ] as const)("posting a comment goes to it %s, a little way down the story", async (_how, reducedMotion, behavior) => {
    device.reducedMotion = reducedMotion;
    const save = waiting<{ error?: string }>();
    posted.mockReturnValue(save.promise);
    const mix = await at(SAM, { comments: COMMENTS });
    Object.assign(mix.scroller(), { scrollTop: 600, clientHeight: 400 });
    mix.scroller().box = { left: 0, top: 0, width: 390, height: 400 };
    await typing(mix, "Same");
    await mix.tap(mix.button("Post comment"));
    expect(posted.mock.calls.map((call) => call.slice(0, 2))).toEqual([[SAM.id, "Same"]]);
    expect(last(mix)).toEqual({ top: 500, behavior });
    await save.finish({});
  });
});
