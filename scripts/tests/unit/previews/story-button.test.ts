// The play button over a story's cover, in the real stories
// (src/features/mix/player-view.tsx) with their real sound: what it draws in
// each status, compared with the outlines in ./expected (taken before it
// shared its code with the round button), and its ring.
import { APPLE, DEEZER, draw, outlineFor, type PhoneAudio, ringOn, SONG, sound, statusOn, tapOn, visit, wait, waitLong } from "./phone-kit";
import { readFileSync } from "node:fs";
import { act, createElement, useLayoutEffect, type ComponentProps } from "react";
import { expect, it } from "vitest";
import type { StoryAudio } from "@/features/mix/story-audio";
import { testUser } from "../support/user";
import { PROMPT, WEDNESDAY_NOON } from "../mix/answer-kit";
import { rackAnswer } from "../mix/rack-kit";

const SAM = rackAnswer("a-sam", { name: "Sam", title: "Nightcall", artist: "Kavinsky" });

async function openStory() {
  const { useStoryAudio, useStoryAudioElement } = await visit();
  const { PlayerView } = await import("@/features/mix/player-view");
  const given: Omit<ComponentProps<typeof PlayerView>, "audio"> = {
    queue: [SAM],
    index: 0,
    details: { [SAM.id]: { caption: null, previewSources: [APPLE, DEEZER], spotifyUrl: "" } },
    comments: [],
    likes: [],
    you: { id: testUser.id, name: "Test Person", photo: null },
    prompt: PROMPT,
    now: WEDNESDAY_NOON,
    onIndex: () => {},
    onRack: () => {},
    onShown: () => {},
  };
  const last = {} as { audio: StoryAudio; element: PhoneAudio };
  function Story({ onDraw }: { onDraw: (audio: StoryAudio, element: PhoneAudio) => void }) {
    const ref = useStoryAudioElement();
    const audio = useStoryAudio(ref);
    useLayoutEffect(() => onDraw(audio, ref.current as unknown as PhoneAudio));
    return createElement(PlayerView, { ...given, audio });
  }
  const { holder } = await draw(createElement(Story, { onDraw: (audio, element) => void Object.assign(last, { audio, element }) }));
  const button = () => {
    const found = holder.querySelectorAll("button").filter((one) => (one.getAttribute("aria-label") ?? "").endsWith(`preview of ${SONG}`));
    expect(found).toHaveLength(1);
    return found[0];
  };
  return {
    audio: last.element,
    button,
    start: () => act(async () => last.audio.start([APPLE, DEEZER])),
    tap: () => tapOn(button()),
    status: () => statusOn(button(), SONG),
    ring: () => ringOn(button()),
  };
}

const expected = (name: string) =>
  readFileSync(new URL(`./expected/${name}.txt`, import.meta.url), "utf8").replaceAll("\r\n", "\n").trimEnd();

it("draws the same button stopped, loading and playing", async () => {
  const story = await openStory();
  expect(outlineFor(story.button())).toBe(expected("story-stopped"));
  await story.start();
  expect(outlineFor(story.button())).toBe(expected("story-loading"));
  await waitLong();
  await sound.reaches(story.audio, 7.5);
  expect(outlineFor(story.button())).toBe(expected("story-playing"));
});

it("pauses and carries on when tapped, playing during the tap itself", async () => {
  const story = await openStory();
  await story.start();
  await waitLong();
  await sound.reaches(story.audio, 7.5);
  await story.tap();
  await wait();
  expect([story.audio.paused, story.status()]).toEqual([true, "stopped"]);
  await story.tap();
  expect(story.audio.plays.at(-1)).toEqual({ src: APPLE, during: "click" });
  await wait();
  expect([story.audio.currentTime, story.status()]).toEqual([7.5, "playing"]);
});

it("has a ring that follows the preview, stays put while paused, and stays full when it finishes", async () => {
  const story = await openStory();
  expect(story.ring()).toEqual({ filled: 0, seen: false });
  await story.start();
  await waitLong();
  await sound.reaches(story.audio, 15);
  expect(story.ring()).toEqual({ filled: 0.5, seen: true });
  await story.tap();
  await waitLong();
  expect(story.ring()).toEqual({ filled: 0.5, seen: true });
  await story.tap();
  await waitLong();
  await sound.finishes(story.audio);
  expect(story.ring()).toEqual({ filled: 1, seen: true });
  await story.start();
  await wait();
  expect(story.ring()).toEqual({ filled: 0, seen: false });
});
