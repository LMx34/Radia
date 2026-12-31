import { isFreshPlay, recordPlayback } from "@/features/analytics/playbacks";
import { recordTiming } from "@/features/analytics/timing-queue";
import { previewProvider } from "./sources";

// Plays 30-second previews on one audio element, for the round play button
// (src/features/pick/preview-button.tsx) and the Midweek Mix's stories
// (src/features/mix/story-audio.ts).
//
// A preview has a list of addresses to try, in order (Apple's, then
// Deezer's). If one won't play (it's gone, or Deezer has no preview any
// more), the next is tried.
//
// Phones only let sound start from a tap, so `start` and `toggle` call the
// element's play() straight away, never after waiting for something.
//
// For the admin centre:
// - how long from the tap until sound starts is timed whenever it has to
//   load (carrying on with a loaded preview is instant, so isn't);
// - a tap on play that starts from the beginning counts as a playback once
//   it plays, whichever address worked. Carrying on part-way through
//   doesn't, and neither does `start` (nobody chose to play it).

export type PreviewStatus = "stopped" | "loading" | "playing";

// Only one preview plays at a time: starting one pauses the last.
let playingNow: HTMLAudioElement | null = null;

// HTMLMediaElement.HAVE_FUTURE_DATA: enough loaded to start at once.
const HAVE_FUTURE_DATA = 3;

type Attempt = {
  tapped: boolean; // it comes from a tap, so it's timed
  newSong?: boolean; // not what's loaded, so it has to load whatever the element says
  counts?: boolean; // a playback, once it plays
  pickId?: string;
};

export class PreviewPlayer {
  private audio: HTMLAudioElement | null = null;
  // The address that last worked (or is to be tried first).
  private index = 0;
  // Whether this run-through has already counted as a playback, so pausing
  // in the first instant (still at 0s) and playing again doesn't count twice.
  private counted = false;
  // Each attempt gets a number, so a slow one that's been overtaken by a
  // newer one gives up quietly.
  private run = 0;
  // While an attempt is starting, the "pause" from the preview it replaced
  // isn't news.
  private starting = false;

  constructor(
    private readonly onStatus: (status: PreviewStatus) => void,
    private sources: string[] = [],
  ) {}

  // Plays on this element until the function it returns is called, which
  // stops the sound. It works as an <audio>'s `ref`: React calls that
  // function when the element leaves the screen, and when its page is kept
  // in the background, hidden (which wouldn't stop the sound by itself).
  readonly attach = (audio: HTMLAudioElement): (() => void) => {
    this.audio = audio;
    const listeners = {
      playing: () => {
        this.starting = false;
        this.onStatus("playing");
      },
      waiting: () => this.onStatus("loading"),
      pause: () => {
        if (!this.starting) this.onStatus("stopped");
      },
      ended: () => this.onStatus("stopped"),
    };
    for (const [type, listener] of Object.entries(listeners)) audio.addEventListener(type, listener);
    return () => {
      for (const [type, listener] of Object.entries(listeners)) audio.removeEventListener(type, listener);
      this.letGo();
      this.audio = null;
      if (playingNow === audio) playingNow = null;
    };
  };

  // The addresses `toggle` plays. Different ones stop what's playing.
  setSources(sources: string[]) {
    if (sources.join(" ") === this.sources.join(" ")) return;
    this.letGo();
    this.sources = sources;
  }

  // Plays these from the beginning, replacing whatever was playing. An empty
  // list just stops. `tapped`: it comes from a tap, so it's timed from here.
  start(sources: string[], { tapped = true }: { tapped?: boolean } = {}) {
    if (sources.length === 0) return this.stop();
    this.sources = sources;
    this.index = 0;
    this.counted = false;
    const { audio } = this;
    if (!audio) return;
    audio.pause();
    // From the beginning, even when it's the same song.
    audio.currentTime = 0;
    void this.attempt(audio, { tapped, newSong: audio.getAttribute("src") !== sources[0] });
  }

  // A tap on play or pause: pauses, or carries on (from the beginning once
  // it has finished). `pickId` is the post's pick, so a playback also counts
  // as a listen of it. Resolves once it's playing, or won't.
  async toggle(pickId?: string) {
    const { audio } = this;
    if (!audio) return;
    if (!audio.paused) {
      audio.pause();
      return;
    }
    if (this.sources.length === 0) return;
    const counts = audio.ended || (isFreshPlay(audio) && !this.counted);
    if (audio.ended) audio.currentTime = 0;
    await this.attempt(audio, { tapped: true, counts, pickId });
  }

  // Stops, and forgets what was playing.
  stop() {
    this.letGo();
    this.sources = [];
    this.audio?.load();
  }

  // Stops, and starts again from the first address next time.
  private letGo() {
    this.run += 1;
    this.starting = false;
    this.index = 0;
    this.counted = false;
    this.audio?.pause();
    this.audio?.removeAttribute("src");
    this.onStatus("stopped");
  }

  // Tries each address in turn, from the one that last worked.
  private async attempt(audio: HTMLAudioElement, { tapped, newSong = false, counts = false, pickId }: Attempt) {
    if (playingNow !== audio) playingNow?.pause();
    playingNow = audio;
    this.run += 1;
    const mine = this.run;
    const { sources } = this;
    const started = performance.now();
    const timed = tapped && (newSong || audio.readyState < HAVE_FUTURE_DATA);
    const time = (ok: boolean, source: string) => {
      if (timed) recordTiming("preview-start", performance.now() - started, ok, previewProvider(source));
    };
    this.starting = true;
    this.onStatus("loading");

    for (let index = this.index; index < sources.length; index += 1) {
      const source = sources[index];
      if (audio.getAttribute("src") !== source) audio.src = source;
      let failed: unknown = null;
      try {
        await audio.play();
      } catch (error) {
        failed = error ?? true;
      }
      if (this.run !== mine) return;
      if (!failed) {
        this.starting = false;
        this.index = index;
        if (counts) {
          this.counted = true;
          recordPlayback(pickId);
        }
        time(true, source);
        return;
      }
      // Paused before it started (nothing to record: they changed their
      // mind), or the phone won't play it without a tap: stop here, ready
      // for one. Anything else means this address can't be played.
      const reason = failed instanceof DOMException ? failed.name : null;
      if (reason === "AbortError" || reason === "NotAllowedError") {
        this.starting = false;
        this.onStatus("stopped");
        if (reason === "NotAllowedError") time(false, source);
        return;
      }
    }
    this.starting = false;
    this.onStatus("stopped"); // nothing would play (offline, say)
    time(false, sources.at(-1) ?? "");
  }
}

// How far through its preview an element is, from 0 to 1.
export function progressOf(audio: HTMLAudioElement): number {
  return audio.duration ? audio.currentTime / audio.duration : 0;
}
