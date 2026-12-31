// The first-song question at the end of onboarding (FirstRunSetup in
// src/features/first-run/setup.tsx): searching, choosing, captioning and
// saving a first pick for the upcoming reveal, or leaving it for now. Drawn
// on a pretend device (./live-kit.ts), with the real server actions talking
// to the fake Supabase and a pretend music service.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SongDetails } from "@/lib/music/schema";
import { MusicError } from "@/lib/music/service";
import { fake } from "../support/fake-supabase";
import { nextState } from "../support/next";
import { testUser } from "../support/user";
import { device } from "./live-kit";
import { account, keepProgress, NOW, openHome, progressSaved, READY, REVEAL, searchAnswers } from "./onboarding-kit";

vi.mock("react", async (original) => (await import("./live-kit")).withLiveHooks(await original()));
vi.mock("react/jsx-runtime", async (original) => (await import("./live-kit")).withClassComponents(await original()));
vi.mock("react/jsx-dev-runtime", async (original) => (await import("./live-kit")).withClassComponents(await original()));
// These only work inside Next's own build, or a real page.
vi.mock("next/font/google", () => ({ Bebas_Neue: () => ({ className: "bebas", style: {} }) }));
vi.mock("next/image", async () => {
  const { createElement } = await import("react");
  return { default: ({ src, alt }: { src: string; alt: string }) => createElement("img", { src, alt }) };
});
// However Home is asked to show the new pick, it's counted.
const home = vi.hoisted(() => ({ redrawn: 0 }));
vi.mock("next/navigation", async () => {
  const { Redirect } = await import("../support/next");
  const redraw = () => void (home.redrawn += 1);
  const router = { refresh: redraw, push: redraw, replace: redraw, back() {}, prefetch() {} };
  return {
    redirect: (url: string) => {
      throw new Redirect(url);
    },
    useRouter: () => router,
    usePathname: () => "/",
    useSearchParams: () => new URLSearchParams(),
  };
});
vi.mock("next/cache", async () => {
  const { nextState } = await import("../support/next");
  const redraw = () => void (nextState.refreshes += 1);
  return { refresh: redraw, revalidatePath: redraw, io: async () => {} };
});

const services = vi.hoisted(() => ({ getSong: vi.fn() }));
vi.mock("@/lib/music/service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/music/service")>()),
  music: { getSong: services.getSong, search: vi.fn() },
}));
vi.mock("@/features/pick/album-art", () => ({ findAlbumColour: async () => "#3a86ff" }));

const DOWN = { code: "XX000", message: "down" };
const SPOTIFY_DOWN = "Spotify isn’t responding right now. Please try again.";

let asked: string[] = [];

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  home.redrawn = 0;
  services.getSong.mockImplementation(async (id: string) =>
    SongDetails.create({
      spotifyId: id,
      title: "Paper Lanterns",
      artists: ["The Made Ups"],
      album: "Dusk",
      durationMs: 200_000,
      isrc: null,
      cover: null,
      links: { spotify: `https://open.spotify.com/track/${id}`, appleMusic: null, deezer: null },
      previews: { itunes: null, deezerId: null },
      explicit: true,
    }),
  );
  account({ preferences: { onboarding: "first-song" } });
  device(READY);
  asked = searchAnswers();
});

afterEach(() => {
  vi.useRealTimers();
});

async function openQuestion() {
  const page = await openHome();
  expect(page.step()).toBe("first-song");
  return page;
}

async function openConfirm() {
  const page = await openQuestion();
  await page.search("paper");
  await page.choose("Paper Lanterns");
  expect(page.has("Save pick")).toBe(true);
  return page;
}

const savedPick = () => fake().argsOf("table:picks", "upsert")?.[0];

describe("the question", () => {
  it("shows again, not the walkthrough, if Radia was closed on it", async () => {
    const page = await openQuestion();
    expect(page.cards()).toEqual([]);
    expect(progressSaved()).toEqual([]);
    await openQuestion();
  });

  it("says what it's asking and which reveal it's for", async () => {
    const page = await openQuestion();
    expect(page.text()).toContain("Pick your first song");
    // The normal picker's wording, or the spec's own example.
    expect(page.text()).toMatch(/For the reveal on Sunday 3 January(, 1pm Brisbane time| at 1pm)/);
  });

  it("searches as you type, with an E badge on explicit songs and a preview beside each", async () => {
    const page = await openQuestion();
    expect(page.result("Paper Lanterns")).toBeNull();
    await page.search("paper");
    expect(asked).toEqual(["paper"]);
    expect(page.result("Paper Lanterns")).toMatch(/Explicit.*The Made Ups/);
    expect(page.result("Slow Ferry")).toContain("Nobody Real");
    expect(page.result("Slow Ferry")).not.toContain("Explicit");
    expect(page.hasPreview("Paper Lanterns")).toBe(true);
    expect(page.hasPreview("Slow Ferry")).toBe(true);
  });

  it("isn't asked when they already have a pick, or that can't be checked", async () => {
    await openQuestion();
    account({ preferences: { onboarding: "first-song" }, pick: true });
    expect((await openHome()).step()).toBeNull();
    fake().calls.length = 0;
    account({ preferences: { onboarding: "first-song" }, pick: null });
    expect((await openHome()).step()).toBeNull();
    expect(progressSaved(), "it may be asked another time").toEqual([]);
  });

  it.each(["Not now", "Esc or the back gesture"])("closes to Home with %s, and never comes back", async (way) => {
    const page = await openQuestion();
    await (way === "Not now" ? page.tap("Not now") : page.cancel());
    expect(page.step()).toBeNull();
    expect(progressSaved()).toEqual(["done"]);
    expect(savedPick()).toBeUndefined();
    keepProgress();
    expect((await openHome()).step()).toBeNull();
  });

  it("still closes when progress can't be saved", async () => {
    fake().answer("rpc:set_my_preference", { error: DOWN });
    const page = await openQuestion();
    await page.tap("Not now");
    expect(progressSaved()).toEqual(["done"]);
    expect(page.step()).toBeNull();
  });
});

describe("the confirm screen", () => {
  it("shows the song with its preview, an optional caption with a counter, and Save pick", async () => {
    const page = await openConfirm();
    expect(page.text()).toContain("Paper Lanterns");
    expect(page.text()).toContain("The Made Ups");
    expect(page.text()).not.toContain("Slow Ferry");
    expect(page.hasPreview("Paper Lanterns")).toBe(true);
    expect(page.text()).toMatch(/\b0 ?\/ ?150\b/);
    await page.writeCaption("Tune!");
    expect(page.text()).toMatch(/\b5 ?\/ ?150\b/);
  });

  it.each(["← Back to search", "Esc or the back gesture"])("goes back to the same search and results with %s", async (way) => {
    const page = await openConfirm();
    await (way === "← Back to search" ? page.tap(way) : page.cancel());
    expect(page.step()).toBe("first-song");
    expect(page.has("Save pick")).toBe(false);
    expect(page.searched()).toBe("paper");
    expect(page.result("Paper Lanterns")).not.toBeNull();
    expect(page.result("Slow Ferry")).not.toBeNull();
    expect(asked).toEqual(["paper"]);
    expect(progressSaved()).toEqual([]);
  });
});

describe("saving the first pick", () => {
  it("saves it for the upcoming reveal, never the Midweek Mix, and says they're locked in", async () => {
    const page = await openConfirm();
    await page.writeCaption("Tune!");
    await page.save();
    expect(savedPick()).toMatchObject({
      user_id: testUser.id,
      reveal_at: new Date(REVEAL).toISOString(),
      spotify_track_id: "T1",
      caption: "Tune!",
    });
    expect(fake().calls.filter((call) => call.key.includes("mix"))).toEqual([]);
    expect(page.text()).toContain("You’re locked in");
    expect(page.text()).toMatch(/Sunday 3 January\b.{0,5}\b1pm\b/);
    expect(page.has("Save pick")).toBe(false);
  });

  it("goes to Home, showing the new pick, and never asks again", async () => {
    const page = await openConfirm();
    await page.save();
    expect(page.has("Go to Home")).toBe(true);
    await page.tap("Go to Home");
    expect(page.step()).toBeNull();
    expect(home.redrawn + nextState.refreshes, "Home was asked to show the new pick").toBeGreaterThan(0);
    expect(progressSaved().at(-1)).toBe("done");
    keepProgress();
    expect((await openHome()).step()).toBeNull();
  });

  it("names the reveal it was really saved for when one happens while they're choosing", async () => {
    const page = await openConfirm();
    vi.setSystemTime(REVEAL + 1000);
    await page.save();
    expect(savedPick()).toMatchObject({ reveal_at: "2027-01-10T03:00:00.000Z" });
    expect(page.text()).toContain("You’re locked in");
    expect(page.text()).toMatch(/Sunday 10 January\b.{0,5}\b1pm\b/);
    expect(page.text()).not.toContain("Sunday 3 January");
  });

  it("says what went wrong on the confirm screen, keeping the caption and the progress", async () => {
    const page = await openConfirm();
    await page.writeCaption("Tune!");
    services.getSong.mockRejectedValueOnce(new MusicError("down"));
    await page.save();
    expect(page.text()).toContain(SPOTIFY_DOWN);
    expect(page.text()).not.toContain("You’re locked in");
    expect(page.caption()).toBe("Tune!");
    expect(page.has("Save pick")).toBe(true);
    expect(progressSaved()).toEqual([]);

    await page.save(); // working again
    expect(page.text()).toContain("You’re locked in");
  });

  it("refuses a caption over 150 characters, keeping it to shorten", async () => {
    const page = await openConfirm();
    await page.writeCaption("a".repeat(151));
    await page.save();
    expect(page.text()).toContain("Please keep your caption to 150 characters or fewer.");
    expect(page.caption()).toBe("a".repeat(151));
    expect(savedPick()).toBeUndefined();
    expect(progressSaved()).toEqual([]);
  });
});
