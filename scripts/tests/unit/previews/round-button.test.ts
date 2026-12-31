// The round play button on posts, Home and song search
// (src/features/pick/preview-button.tsx): what it draws, compared with the
// outlines in ./expected (taken before it shared its code with the Midweek
// Mix's stories), its ring, which pick it counts for, and when it stops.
import { APPLE, DEEZER, draw, outlineFor, phone, type PhoneAudio, playbacks, SONG, sound, tapOn, timings, visit, wait, waitLong } from "./phone-kit";
import { readFileSync } from "node:fs";
import { Activity, createElement } from "react";
import { describe, expect, it } from "vitest";
import type { PageElement } from "../mix/page-dom";

const NEW_APPLE = "https://audio.example/ribs.m4a";
const NEW_DEEZER = "/api/previews/deezer/456";

function expectMarkup(name: string, holder: PageElement) {
  const file = new URL(`./expected/${name}.txt`, import.meta.url);
  expect(outlineFor(holder.childNodes[0] as PageElement)).toBe(readFileSync(file, "utf8").replaceAll("\r\n", "\n").trimEnd());
}

// A preview stopped while its first address was still loading: it stays
// paused, the next address isn't tried and nothing is recorded.
function expectNothingMore(audio: PhoneAudio) {
  expect(audio.paused).toBe(true);
  expect(audio.plays.map(({ src }) => src)).toEqual([APPLE]);
  expect([timings(), playbacks()]).toEqual([[], []]);
}

describe("what it draws", () => {
  it.each(["lg", "sm"] as const)("is unchanged at size %s: stopped, loading and playing", async (size) => {
    const button = await (await visit()).openButton({ size, className: "absolute right-3 bottom-3" });
    expectMarkup(`button-${size}-stopped`, button.holder);
    await button.tap();
    expectMarkup(`button-${size}-loading`, button.holder);
    await waitLong();
    await sound.reaches(button.audio, 7.5);
    expectMarkup(`button-${size}-playing`, button.holder);
  });

  it("is the large size unless told otherwise", async () => {
    const app = await visit();
    const [plain, large] = [await app.openButton(), await app.openButton({ size: "lg" })];
    expect(outlineFor(plain.holder)).toBe(outlineFor(large.holder));
  });

  it("downloads nothing until it's tapped", async () => {
    const { audio, tap } = await (await visit()).openButton();
    await waitLong();
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.hasAttribute("src")).toBe(false);
    expect(audio.plays).toEqual([]);
    await tap();
    expect(audio.getAttribute("src")).toBe(APPLE);
  });
});

describe("its ring", () => {
  it("follows the preview, stays put while paused, and empties when it finishes", async () => {
    const button = await (await visit()).openButton();
    expect(button.ring()).toEqual({ filled: 0, seen: false });
    await button.tap();
    await waitLong();
    await sound.reaches(button.audio, 7.5);
    expect(button.ring()).toEqual({ filled: 0.25, seen: true });
    await sound.reaches(button.audio, 15);
    expect(button.ring()).toEqual({ filled: 0.5, seen: true });
    await button.tap();
    await waitLong();
    expect(button.status()).toBe("stopped");
    expect(button.ring()).toEqual({ filled: 0.5, seen: true });
    await button.tap();
    await waitLong();
    await sound.finishes(button.audio);
    expect(button.ring()).toEqual({ filled: 0, seen: false });
  });
});

describe("the playbacks it counts", () => {
  it("gives a post's pick ID, on the first play and again after it finished", async () => {
    const button = await (await visit()).openButton({ pickId: "pick-1" });
    await button.tap();
    expect(playbacks()).toEqual([]);
    await waitLong();
    expect(playbacks()).toEqual(["pick-1"]);
    await sound.finishes(button.audio);
    await button.tap();
    await waitLong();
    expect(playbacks()).toEqual(["pick-1", "pick-1"]);
  });

  it("gives no pick ID for Home's", async () => {
    const button = await (await visit()).openButton();
    await button.tap();
    await waitLong();
    expect(playbacks()).toEqual([undefined]);
  });

  it("counts once when it's paused at 0 seconds and played again", async () => {
    const button = await (await visit()).openButton({ pickId: "pick-1" });
    await button.tap();
    await waitLong();
    await button.tap();
    await wait();
    expect(button.audio.currentTime).toBe(0);
    await button.tap();
    await waitLong();
    expect(button.status()).toBe("playing");
    expect(playbacks()).toEqual(["pick-1"]);
  });

  it("counts once when it's paused before it starts and played again", async () => {
    const button = await (await visit()).openButton({ pickId: "pick-1" });
    await button.tap();
    await wait(100);
    await button.tap();
    await waitLong();
    expect(playbacks()).toEqual([]);
    await button.tap();
    await waitLong();
    expect(playbacks()).toEqual(["pick-1"]);
  });
});

describe("when its addresses change", () => {
  it("stops a playing preview, and the next tap starts with the new first address", async () => {
    phone.broken.add(APPLE); // so the second address was the one that worked
    const button = await (await visit()).openButton();
    await button.tap();
    await waitLong();
    await sound.reaches(button.audio, 5);
    await button.change({ sources: [NEW_APPLE, NEW_DEEZER], song: "Ribs by Lorde" });
    await wait();
    expect([button.audio.paused, button.status()]).toEqual([true, "stopped"]);
    await button.tap();
    await waitLong();
    expect(button.audio.plays.map(({ src }) => src)).toEqual([APPLE, DEEZER, NEW_APPLE]);
    expect([button.audio.currentTime, button.status()]).toEqual([0, "playing"]);
  });

  it("stops one that's still loading, trying and recording nothing more", async () => {
    const button = await (await visit()).openButton();
    await button.tap();
    await wait(100);
    await button.change({ sources: [NEW_APPLE, NEW_DEEZER], song: "Ribs by Lorde" });
    await waitLong();
    expect(button.status()).toBe("stopped");
    expectNothingMore(button.audio);
  });

  it("counts the new song's first play, though the last was paused at 0 seconds", async () => {
    const button = await (await visit()).openButton({ pickId: "pick-1" });
    await button.tap();
    await waitLong();
    await button.tap();
    await wait();
    await button.change({ sources: [NEW_APPLE, NEW_DEEZER], song: "Ribs by Lorde", pickId: "pick-2" });
    await button.tap();
    await waitLong();
    expect(button.status()).toBe("playing");
    expect(playbacks()).toEqual(["pick-1", "pick-2"]);
  });

  it("carries on when it's redrawn with the same addresses", async () => {
    const button = await (await visit()).openButton();
    await button.tap();
    await waitLong();
    await button.change({ sources: [APPLE, DEEZER] });
    await wait();
    expect([button.audio.paused, button.status()]).toEqual([false, "playing"]);
  });
});

describe("when it's no longer on screen", () => {
  it("stops when it's taken off the page", async () => {
    const button = await (await visit()).openButton();
    await button.tap();
    await waitLong();
    expect(button.audio.paused).toBe(false);
    await button.remove();
    expect(button.audio.paused).toBe(true);
  });

  it("stays stopped when it's taken off the page while still loading", async () => {
    const button = await (await visit()).openButton();
    await button.tap();
    await wait(100);
    await button.remove();
    await waitLong();
    expectNothingMore(button.audio);
  });

  // The button on a page that can be hidden, as Next keeps recent pages.
  async function openPage() {
    const { PreviewButton } = await visit();
    const button = createElement(PreviewButton, { sources: [APPLE, DEEZER], song: SONG });
    const pageWith = (mode: "visible" | "hidden") => {
      const props = { mode, children: button };
      return createElement(Activity, props);
    };
    const { holder, redraw } = await draw(pageWith("visible"));
    const audio = holder.querySelector("audio") as PhoneAudio;
    await tapOn(holder.querySelector("button")!);
    return { audio, hide: () => redraw(pageWith("hidden")) };
  }

  it("stops when its page is hidden in the background", async () => {
    const { audio, hide } = await openPage();
    await waitLong();
    expect(audio.paused).toBe(false);
    await hide();
    expect(audio.paused).toBe(true);
  });

  it("stays stopped when its page is hidden while still loading", async () => {
    const { audio, hide } = await openPage();
    await wait(100);
    await hide();
    await waitLong();
    expectNothingMore(audio);
  });
});
