// What the round play button (src/features/pick/preview-button.tsx) and the
// Midweek Mix's stories (src/features/mix/story-audio.ts) do alike: trying
// each address in turn, what happens when a phone refuses, one preview at a
// time, and what's timed and counted for the admin centre.
import { APPLE, DEEZER, LENGTH, LOADS_IN, phone, playbacks, sound, timed, timings, visit, wait, waitLong } from "./phone-kit";
import { act } from "react";
import { describe, expect, it } from "vitest";

const SOURCES = [APPLE, DEEZER];

// Each way of playing a preview. `begin` is the tap that first plays it:
// on the button, or the one that opens or moves to a story.
const WAYS = [
  {
    name: "the round button",
    open: async (sources = SOURCES) => {
      const button = await (await visit()).openButton({ sources });
      return { ...button, begin: button.tap };
    },
  },
  {
    name: "a story",
    open: async (sources = SOURCES) => {
      const stories = await (await visit()).openStories();
      return { ...stories, begin: () => stories.start(sources) };
    },
  },
];

describe.each(WAYS)("$name", ({ open }) => {
  const tried = (player: { audio: { plays: { src: string | null }[] } }) => player.audio.plays.map(({ src }) => src);

  describe("trying the addresses", () => {
    it("plays the first when it works, and leaves the next alone", async () => {
      const player = await open();
      await player.begin();
      await waitLong();
      expect(player.status()).toBe("playing");
      expect(player.audio.paused).toBe(false);
      expect(tried(player)).toEqual([APPLE]);
    });

    it("tries the next when one can't be played, staying on loading meanwhile", async () => {
      phone.broken.add(APPLE);
      const player = await open();
      await player.begin();
      await wait(LOADS_IN + 5);
      expect(tried(player)).toEqual([APPLE, DEEZER]);
      expect(player.status()).toBe("loading");
      await wait(LOADS_IN);
      expect(player.status()).toBe("playing");
    });

    it("carries on with the one that worked, from the same place", async () => {
      phone.broken.add(APPLE);
      const player = await open();
      await player.begin();
      await waitLong();
      await sound.reaches(player.audio, 12.5);
      await player.tap();
      await wait();
      await player.tap();
      await wait();
      expect(tried(player)).toEqual([APPLE, DEEZER, DEEZER]);
      expect(player.audio.currentTime).toBe(12.5);
      expect(player.status()).toBe("playing");
    });

    it("goes back to stopped when nothing plays", async () => {
      phone.broken.add(APPLE).add(DEEZER);
      const player = await open();
      await player.begin();
      await waitLong();
      expect(tried(player)).toEqual([APPLE, DEEZER]);
      expect(player.status()).toBe("stopped");
    });

    it("stops at the first when the phone won't allow it, ready to tap again", async () => {
      phone.allowsSound = false;
      const player = await open();
      await player.begin();
      await waitLong();
      expect(tried(player)).toEqual([APPLE]);
      expect(player.status()).toBe("stopped");
      phone.allowsSound = true;
      await player.tap();
      expect(player.status()).toBe("loading");
      await waitLong();
      expect(tried(player)).toEqual([APPLE, APPLE]);
      expect(player.status()).toBe("playing");
    });

    it("stops at the first when it's paused before it starts, ready to tap again", async () => {
      phone.takes[APPLE] = 1000;
      const player = await open();
      await player.begin();
      await wait(100);
      await player.tap();
      await waitLong();
      expect(tried(player)).toEqual([APPLE]);
      expect(player.status()).toBe("stopped");
      expect(player.audio.paused).toBe(true);
      await player.tap();
      await waitLong();
      expect(tried(player)).toEqual([APPLE, APPLE]);
      expect(player.status()).toBe("playing");
    });
  });

  describe("the status", () => {
    it("is loading from the start until sound plays", async () => {
      const player = await open();
      expect(player.status()).toBe("stopped");
      await player.begin();
      expect(player.status()).toBe("loading");
      await wait(LOADS_IN - 10);
      expect(player.status()).toBe("loading");
      await wait(20);
      expect(player.status()).toBe("playing");
    });

    it("is loading again while it waits for more to download", async () => {
      const player = await open();
      await player.begin();
      await waitLong();
      await sound.runsOut(player.audio);
      expect(player.status()).toBe("loading");
      await sound.catchesUp(player.audio);
      expect(player.status()).toBe("playing");
    });

    it("is stopped when paused", async () => {
      const player = await open();
      await player.begin();
      await waitLong();
      await player.tap();
      await wait();
      expect(player.audio.paused).toBe(true);
      expect(player.status()).toBe("stopped");
    });

    it("is stopped when finished, and the next tap plays it from the beginning", async () => {
      const player = await open();
      await player.begin();
      await waitLong();
      await sound.finishes(player.audio);
      expect(player.audio.currentTime).toBe(LENGTH);
      expect(player.status()).toBe("stopped");
      await player.tap();
      await wait();
      expect(player.audio.currentTime).toBe(0);
      expect(player.status()).toBe("playing");
    });
  });

  describe("timing", () => {
    it("times a tap that has to load once, from the tap until it plays, with its provider", async () => {
      const player = await open();
      await player.begin();
      await wait(LOADS_IN - 10);
      expect(timings()).toEqual([]);
      await waitLong();
      expect(timings()).toEqual([timed(LOADS_IN, true, "itunes")]);
    });

    it("times from the tap to the address that played, with that one's provider", async () => {
      phone.broken.add(APPLE);
      phone.takes = { [APPLE]: 200, [DEEZER]: 700 };
      const player = await open();
      await player.begin();
      await waitLong();
      expect(timings()).toEqual([timed(900, true, "deezer")]);
    });

    it("records a failure when the phone refuses, with that address's provider", async () => {
      phone.allowsSound = false;
      const player = await open();
      await player.begin();
      await waitLong();
      expect(timings()).toEqual([timed(0, false, "itunes")]);
    });

    it("records one failure when nothing plays, with the last address's provider", async () => {
      phone.broken.add(APPLE).add(DEEZER);
      const player = await open();
      await player.begin();
      await waitLong();
      expect(timings()).toEqual([timed(2 * LOADS_IN, false, "deezer")]);
    });

    it("records nothing when it was paused before it started, then times and counts the next tap", async () => {
      phone.takes[APPLE] = 1000;
      const player = await open();
      await player.begin();
      await wait(100);
      await player.tap();
      await wait(100);
      expect([timings(), playbacks()]).toEqual([[], []]);
      await player.tap();
      await waitLong();
      expect(playbacks()).toHaveLength(1);
      // 1000ms to load, 200 of them before this tap.
      expect(timings()).toEqual([timed(800, true, "itunes")]);
    });

    it("records nothing when enough was already loaded", async () => {
      const player = await open();
      await player.begin();
      await waitLong();
      await sound.reaches(player.audio, 5);
      await player.tap();
      await wait();
      await player.tap();
      await waitLong();
      await sound.finishes(player.audio);
      await player.tap();
      await waitLong();
      expect(player.status()).toBe("playing");
      expect(timings()).toHaveLength(1); // the first tap's
    });

    it("times carrying on when there isn't enough loaded to start", async () => {
      const player = await open();
      await player.begin();
      await waitLong();
      await sound.reaches(player.audio, 5);
      await sound.runsOut(player.audio);
      await player.tap();
      await wait();
      await player.tap();
      await wait(400);
      expect(timings()).toHaveLength(1);
      await sound.catchesUp(player.audio);
      expect(timings()).toEqual([timed(LOADS_IN, true, "itunes"), timed(400, true, "itunes")]);
    });
  });

  describe("playbacks", () => {
    it("counts a tap on play from the beginning once it plays, after the phone refused", async () => {
      phone.allowsSound = false;
      const player = await open();
      await player.begin();
      await waitLong();
      expect(playbacks()).toEqual([]);
      phone.allowsSound = true;
      await player.tap();
      await wait(LOADS_IN - 10);
      expect(playbacks()).toEqual([]);
      await waitLong();
      expect(playbacks()).toHaveLength(1);
    });

    it("counts it once when the first address can't be played", async () => {
      phone.allowsSound = false;
      phone.broken.add(APPLE);
      const player = await open();
      await player.begin();
      await waitLong();
      phone.allowsSound = true;
      await player.tap();
      await wait(LOADS_IN + 5);
      expect(playbacks()).toEqual([]);
      await waitLong();
      expect(playbacks()).toHaveLength(1);
    });

    it("counts nothing when nothing plays", async () => {
      phone.allowsSound = false;
      phone.broken.add(APPLE).add(DEEZER);
      const player = await open();
      await player.begin();
      await waitLong();
      phone.allowsSound = true;
      await player.tap();
      await waitLong();
      expect(player.audio.plays).toHaveLength(3);
      expect(playbacks()).toEqual([]);
    });

    it("doesn't count carrying on part-way through", async () => {
      const player = await open();
      await player.begin();
      await waitLong();
      const before = playbacks().length;
      await sound.reaches(player.audio, 12.5);
      await player.tap();
      await wait();
      await player.tap();
      await waitLong();
      expect(player.status()).toBe("playing");
      expect(playbacks()).toHaveLength(before);
    });

    it("counts playing again after it finished", async () => {
      const player = await open();
      await player.begin();
      await waitLong();
      const before = playbacks().length;
      await sound.finishes(player.audio);
      expect(playbacks()).toHaveLength(before);
      await player.tap();
      await waitLong();
      expect(playbacks()).toHaveLength(before + 1);
    });
  });
});

describe("playing during the tap itself", () => {
  it("is what the round button does, first and when carrying on", async () => {
    const button = await (await visit()).openButton();
    await button.tap();
    await waitLong();
    await sound.reaches(button.audio, 5);
    await button.tap();
    await wait();
    await button.tap();
    expect(button.audio.plays).toEqual([
      { src: APPLE, during: "click" },
      { src: APPLE, during: "click" },
    ]);
  });

  it("is what a story does, when started and when carrying on", async () => {
    const stories = await (await visit()).openStories();
    let atOnce = 0;
    await act(async () => {
      stories.sound().start(SOURCES);
      atOnce = stories.audio.plays.length;
    });
    expect(atOnce).toBe(1);
    await waitLong();
    await sound.reaches(stories.audio, 5);
    await stories.tap();
    await wait();
    await act(async () => {
      stories.sound().toggle();
      atOnce = stories.audio.plays.length;
    });
    expect(atOnce).toBe(2);
  });
});

describe("one preview at a time", () => {
  it("pauses a button's preview when another button's starts", async () => {
    const app = await visit();
    const first = await app.openButton();
    const second = await app.openButton({ sources: ["https://audio.example/ribs.m4a"], song: "Ribs by Lorde" });
    await first.tap();
    await waitLong();
    await sound.reaches(first.audio, 5);
    await second.tap();
    await waitLong();
    expect([first.audio.paused, first.status()]).toEqual([true, "stopped"]);
    expect([second.audio.paused, second.status()]).toEqual([false, "playing"]);
    // …and back again, from where it was.
    await first.tap();
    await waitLong();
    expect([first.status(), first.audio.currentTime]).toEqual(["playing", 5]);
    expect([second.audio.paused, second.status()]).toEqual([true, "stopped"]);
  });

  it("stops a button's preview that's still loading, recording nothing for it", async () => {
    const app = await visit();
    const first = await app.openButton({ pickId: "first" });
    const second = await app.openButton({ pickId: "second", sources: [DEEZER], song: "Ribs by Lorde" });
    phone.takes[APPLE] = 1000;
    await first.tap();
    await wait(100);
    await second.tap();
    await waitLong();
    expect([first.audio.paused, first.status()]).toEqual([true, "stopped"]);
    expect(first.audio.plays).toHaveLength(1);
    expect(second.status()).toBe("playing");
    expect(playbacks()).toEqual(["second"]);
    expect(timings()).toEqual([timed(LOADS_IN, true, "deezer")]);
  });

  it("pauses a button's preview when a story starts, and when a story carries on", async () => {
    const app = await visit();
    const button = await app.openButton();
    const stories = await app.openStories();
    await button.tap();
    await waitLong();
    await stories.start(["https://audio.example/ribs.m4a"]);
    await waitLong();
    expect([button.audio.paused, button.status()]).toEqual([true, "stopped"]);
    expect(stories.status()).toBe("playing");

    await sound.reaches(stories.audio, 5);
    await stories.tap();
    await wait();
    await button.tap();
    await waitLong();
    expect(button.status()).toBe("playing");
    await stories.tap();
    await waitLong();
    expect([button.audio.paused, button.status()]).toEqual([true, "stopped"]);
    expect(stories.status()).toBe("playing");
  });
});
