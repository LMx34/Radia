// Your answer in the Midweek Mix pop-out, and adding or editing its caption.
// The pop-out is drawn by the real React in a pretend page (./pop-out.ts).
import { describe, expect, it } from "vitest";
import { captionSaved, openMix, SAM, sent, waiting, YOURS } from "./pop-out";
import { answerRow, SATURDAY_MORNING } from "./answer-kit";
import { resized, valueOf } from "./page-dom";

const SAVED = "Windows down, volume up"; // the caption already saved
const NOT_SAVED = "We couldn’t save your caption. Please try again.";

const yours = (caption: string | null = SAVED, now?: number) =>
  openMix({ answer: answerRow({ caption }), answers: [YOURS, SAM], ...(now ? { now } : {}) });
const editing = async (caption: string | null = SAVED) => {
  const mix = await yours(caption);
  await mix.tap(mix.button(caption ? "Edit caption" : "Add caption"));
  return mix;
};
const isEditing = (mix: Awaited<ReturnType<typeof yours>>) => mix.has('textarea[name="caption"]');

describe("your answer", () => {
  it("shows your song and caption, with “Edit caption”", async () => {
    const mix = await yours();
    expect(mix.wordsOf(mix.one('[data-part="your-answer"]'))).toBe("Mr. Brightside The Killers");
    expect(mix.words()).toContain(SAVED);
    expect(mix.hasButton("Edit caption")).toBe(true);
    expect(mix.hasButton("Add caption")).toBe(false);
    expect(isEditing(mix)).toBe(false);
  });

  it("offers “Add caption” when there isn't one", async () => {
    const mix = await yours(null);
    expect(mix.hasButton("Add caption")).toBe(true);
    expect(mix.hasButton("Edit caption")).toBe(false);
  });
});

describe("editing your caption", () => {
  it("starts from the saved caption, with the box ready to type in", async () => {
    const mix = await editing();
    expect(valueOf(mix.captionBox())).toBe(SAVED);
    expect(mix.count()).toEqual({ text: `${SAVED.length} / 150`, rose: false });
    expect(mix.hasFocus(mix.captionBox())).toBe(true);
    expect(mix.hasButton("Edit caption")).toBe(false);
  });

  it("starts empty when adding one", async () => {
    const mix = await editing(null);
    expect(valueOf(mix.captionBox())).toBe("");
    expect(mix.count().text).toBe("0 / 150");
  });

  it("counts as it will be saved, and turns rose past 150", async () => {
    const mix = await editing();
    await mix.write(mix.captionBox(), `  ${"🎧".repeat(150)}\n`);
    expect(mix.count()).toEqual({ text: "150 / 150", rose: false });
    await mix.write(mix.captionBox(), "🎧".repeat(151));
    expect(mix.count()).toEqual({ text: "151 / 150", rose: true });
  });

  it("“Cancel” closes it without saving, and the next edit starts from the saved caption again", async () => {
    const mix = await editing();
    await mix.write(mix.captionBox(), "Second thoughts");
    await mix.tap(mix.button("Cancel"));
    expect(isEditing(mix)).toBe(false);
    expect(captionSaved).not.toHaveBeenCalled();
    expect(mix.words()).toContain(SAVED);
    expect(mix.words()).not.toContain("Second thoughts");
    await mix.tap(mix.button("Edit caption"));
    expect(valueOf(mix.captionBox())).toBe(SAVED);
  });

  it("saving sends the answer and what you wrote, and closes once it has worked", async () => {
    const save = waiting<{ saved?: boolean }>();
    captionSaved.mockReturnValue(save.promise);
    const mix = await editing();
    await mix.write(mix.captionBox(), "Even louder");
    await mix.tap(mix.button("Save caption"));
    expect(captionSaved).toHaveBeenCalledTimes(1);
    expect(sent(captionSaved.mock.calls[0][1])).toEqual({ answerId: answerRow().id, caption: "Even louder" });
    expect(isEditing(mix)).toBe(true);
    expect(mix.wordsOf(mix.submit())).toBe("One moment…");
    expect(mix.submit().hasAttribute("disabled")).toBe(true);
    await save.finish({ saved: true });
    expect(isEditing(mix)).toBe(false);
    await mix.refresh({ answer: answerRow({ caption: "Even louder" }) });
    expect(mix.words()).toContain("Even louder");
    expect(mix.hasButton("Edit caption")).toBe(true);
  });

  it("stays open with the message and your words when it isn't saved, and can be tried again", async () => {
    captionSaved.mockResolvedValueOnce({ error: NOT_SAVED });
    const mix = await editing();
    await mix.write(mix.captionBox(), "Even louder");
    await mix.tap(mix.button("Save caption"));
    expect(mix.formMessage()).toBe(NOT_SAVED);
    expect(valueOf(mix.captionBox())).toBe("Even louder");
    await mix.tap(mix.button("Save caption"));
    expect(sent(captionSaved.mock.calls[1][1])).toEqual({ answerId: answerRow().id, caption: "Even louder" });
    expect(isEditing(mix)).toBe(false);
  });

  it("“Cancel” after it couldn't be saved clears the message and what you wrote", async () => {
    captionSaved.mockResolvedValueOnce({ error: NOT_SAVED });
    const mix = await editing();
    await mix.write(mix.captionBox(), "Even louder");
    await mix.tap(mix.button("Save caption"));
    expect(mix.formMessage()).toBe(NOT_SAVED);
    await mix.tap(mix.button("Cancel"));
    await mix.tap(mix.button("Edit caption"));
    expect(mix.formMessage()).toBe("");
    expect(valueOf(mix.captionBox())).toBe(SAVED);
  });

  it("works after the mix has closed", async () => {
    const mix = await yours(SAVED, SATURDAY_MORNING);
    await mix.tap(mix.button("Edit caption"));
    await mix.write(mix.captionBox(), "");
    await mix.tap(mix.button("Save caption"));
    expect(sent(captionSaved.mock.calls[0][1])).toEqual({ answerId: answerRow().id, caption: "" });
    expect(isEditing(mix)).toBe(false);
  });

  it("is kept in view, buttons and all, as the keyboard comes up", async () => {
    const mix = await editing();
    const scroller = mix.scroller();
    scroller.scrollTop = 0;
    scroller.box = { left: 0, top: 0, width: 390, height: 400 };
    mix.captionBox().box = { left: 0, top: 230, width: 390, height: 90 };
    mix.one("form").box = { left: 0, top: 200, width: 390, height: 240 };
    resized(scroller);
    expect(scroller.scrollTop).toBe(48); // its bottom, 440, 8px above the keyboard at 400
  });
});
