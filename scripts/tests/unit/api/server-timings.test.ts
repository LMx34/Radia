// The server's own timings: /api/search, /api/people and
// /api/previews/deezer/[id] each record how long they took, after the answer
// has gone (with after()), through record_timings.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as searchPeople } from "@/app/api/people/route";
import { GET as deezerPreview } from "@/app/api/previews/deezer/[id]/route";
import { GET as searchSongs } from "@/app/api/search/route";
import { MusicError, type SongSummary } from "@/lib/music/service";
import { fake } from "../support/fake-supabase";
import { runAfter } from "../support/next";
import { signOut } from "../support/user";

const service = vi.hoisted(() => ({ search: vi.fn() }));
vi.mock("@/lib/music/service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/music/service")>()),
  music: { search: service.search },
}));

// The person is connected to Spotify, so song searches are asked (with
// their own token) and timed.
vi.mock("@/features/spotify/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/spotify/session")>()),
  getSpotifyAccess: async () => ({ kind: "token", token: "PERSON-ACCESS-TOKEN" }),
}));

const deezer = vi.hoisted(() => ({ getFreshDeezerPreviewUrl: vi.fn() }));
vi.mock("@/lib/music/providers/deezer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/music/providers/deezer")>()),
  getFreshDeezerPreviewUrl: deezer.getFreshDeezerPreviewUrl,
}));

// Each search or lookup "takes" 1.5 seconds on a fake clock.
const TOOK_MS = 1500;
const slowly = (value: unknown) => async () => {
  vi.advanceTimersByTime(TOOK_MS);
  return value;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "performance", "hrtime"], now: Date.parse("2026-12-06T02:00:00Z") });
  vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("No network in unit tests"))));
});
afterEach(() => {
  vi.useRealTimers();
});

const get = (path: string) => new NextRequest(`https://radia.test${path}`);
const preview = (id: string) =>
  deezerPreview(new NextRequest(`https://radia.test/api/previews/deezer/${id}`), { params: Promise.resolve({ id }) });

const summary: SongSummary = {
  id: "3n3Ppam7vgaVa1iaRUc9Lp",
  title: "Mr. Brightside",
  artists: "The Killers",
  album: "Hot Fuss",
  coverSmallUrl: "https://i.scdn.co/image/small",
  explicit: false,
};
const PREVIEW = "https://cdnt-preview.dzcdn.net/api/1/1/a/b/c/0/brightside.mp3?hdnea=exp=1";

// The events of every record_timings call, once the after() work has run.
async function recordedAfterwards() {
  await runAfter();
  return fake()
    .callsFor("rpc:record_timings")
    .map((call) => (call.args[0] as { p_events: unknown }).p_events);
}

// One record_timings call with one event of this kind. detail is "usually
// null" for these kinds (criterion 9): whatever it is, it must be a valid
// detail, and never the search text.
function expectOneTiming(recorded: unknown[], kind: string, ok: boolean, { exactMs = true } = {}) {
  expect(recorded).toHaveLength(1);
  const events = recorded[0] as { kind: string; ms: number; ok: boolean; detail: unknown }[];
  expect(events).toHaveLength(1);
  const [event] = events;
  expect(Object.keys(event).sort()).toEqual(["detail", "kind", "ms", "ok"]);
  expect(event.kind).toBe(kind);
  expect(event.ok).toBe(ok);
  expect(event.detail === null || (typeof event.detail === "string" && /^[a-z0-9-]{1,32}$/.test(event.detail))).toBe(true);
  expect(String(event.detail)).not.toMatch(/killers|sam/);
  expect(Number.isInteger(event.ms)).toBe(true);
  if (exactMs) {
    expect(event.ms).toBeGreaterThanOrEqual(TOOK_MS);
    expect(event.ms).toBeLessThanOrEqual(TOOK_MS + 1);
  } else {
    expect(event.ms).toBeGreaterThanOrEqual(0);
  }
}

describe("song search's timing", () => {
  it("records song-search-server with how long it took, after the answer", async () => {
    service.search.mockImplementation(slowly([summary]));
    const response = await searchSongs(get("/api/search?q=killers"));
    expect(response.status).toBe(200);
    expect(fake().wasCalled("rpc:record_timings")).toBe(false);
    expectOneTiming(await recordedAfterwards(), "song-search-server", true);
  });

  it("records ok: false when the search fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    service.search.mockImplementation(async () => {
      vi.advanceTimersByTime(TOOK_MS);
      throw new MusicError("down");
    });
    const response = await searchSongs(get("/api/search?q=killers"));
    expect(response.status).toBe(502);
    expectOneTiming(await recordedAfterwards(), "song-search-server", false);
  });

  it("records nothing for a logged-out visitor or a search too short to run", async () => {
    signOut();
    expect((await searchSongs(get("/api/search?q=killers"))).status).toBe(401);
    expect(await recordedAfterwards()).toEqual([]);
    service.search.mockResolvedValue([summary]);
    const { signIn } = await import("../support/user");
    signIn();
    await searchSongs(get("/api/search?q=k"));
    expect(await recordedAfterwards()).toEqual([]);
    // ...while a search that runs is recorded.
    await searchSongs(get("/api/search?q=killers"));
    expect(await recordedAfterwards()).toHaveLength(1);
  });

  it("gives the same answer when recording fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    service.search.mockResolvedValue([summary]);
    fake().answer("rpc:record_timings", { error: { code: "XX000", message: "down" } });
    const response = await searchSongs(get("/api/search?q=killers"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ tracks: [summary] });
    await runAfter().catch(() => {});
    expect(fake().wasCalled("rpc:record_timings")).toBe(true);
  });
});

describe("people search's timing", () => {
  it("records people-search-server with how long it took, after the answer", async () => {
    fake().answer("rpc:search_people", { data: [] });
    // The database "takes" 1.5 seconds: the clock moves when the search is awaited.
    const rpc = fake().client.rpc.bind(fake().client);
    vi.spyOn(fake().client, "rpc").mockImplementation(((name: string, args?: unknown) => {
      if (name === "search_people") vi.advanceTimersByTime(TOOK_MS);
      return rpc(name, args);
    }) as typeof rpc);
    const response = await searchPeople(get("/api/people?q=sam"));
    expect(response.status).toBe(200);
    expect(fake().wasCalled("rpc:record_timings")).toBe(false);
    expectOneTiming(await recordedAfterwards(), "people-search-server", true);
  });

  it("records ok: false when the database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:search_people", { error: { code: "XX000", message: "down" } });
    const response = await searchPeople(get("/api/people?q=sam"));
    expect(response.status).toBe(502);
    expectOneTiming(await recordedAfterwards(), "people-search-server", false, { exactMs: false });
  });

  it("records nothing for a logged-out visitor or a search too short to run", async () => {
    signOut();
    expect((await searchPeople(get("/api/people?q=sam"))).status).toBe(401);
    expect(await recordedAfterwards()).toEqual([]);
    const { signIn } = await import("../support/user");
    signIn();
    await searchPeople(get("/api/people?q=s"));
    expect(await recordedAfterwards()).toEqual([]);
    fake().answer("rpc:search_people", { data: [] });
    await searchPeople(get("/api/people?q=sam"));
    expect(await recordedAfterwards()).toHaveLength(1);
  });

  it("gives the same answer when recording fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:search_people", { data: [] });
    fake().answer("rpc:record_timings", { error: { code: "XX000", message: "down" } });
    const response = await searchPeople(get("/api/people?q=sam"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ people: [] });
    await runAfter().catch(() => {});
    expect(fake().wasCalled("rpc:record_timings")).toBe(true);
  });
});

describe("the Deezer preview's timing", () => {
  it("records deezer-preview-server with how long it took, after the answer", async () => {
    deezer.getFreshDeezerPreviewUrl.mockImplementation(slowly(PREVIEW));
    const response = await preview("3135556");
    expect(response.status).toBe(302);
    expect(fake().wasCalled("rpc:record_timings")).toBe(false);
    expectOneTiming(await recordedAfterwards(), "deezer-preview-server", true);
  });

  it("records ok: false when there's no preview (404)", async () => {
    deezer.getFreshDeezerPreviewUrl.mockImplementation(slowly(null));
    const response = await preview("3135556");
    expect(response.status).toBe(404);
    expectOneTiming(await recordedAfterwards(), "deezer-preview-server", false);
  });

  it("records nothing for a logged-out visitor", async () => {
    signOut();
    expect((await preview("3135556")).status).toBe(401);
    expect(await recordedAfterwards()).toEqual([]);
    const { signIn } = await import("../support/user");
    signIn();
    deezer.getFreshDeezerPreviewUrl.mockResolvedValue(PREVIEW);
    await preview("3135556");
    expect(await recordedAfterwards()).toHaveLength(1);
  });

  it("gives the same answer when recording fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    deezer.getFreshDeezerPreviewUrl.mockResolvedValue(PREVIEW);
    fake().answer("rpc:record_timings", { error: { code: "XX000", message: "down" } });
    const response = await preview("3135556");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(PREVIEW);
    await runAfter().catch(() => {});
    expect(fake().wasCalled("rpc:record_timings")).toBe(true);
  });
});
