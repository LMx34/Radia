// The two searches the app calls from the browser: songs, through the
// person's own Spotify connection (searchSongsFor, src/app/api/search/route.ts),
// which asks someone not connected to connect, and people by name
// (src/app/api/people/route.ts).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as searchPeople } from "@/app/api/people/route";
import { GET as searchSongs } from "@/app/api/search/route";
import { SpotifyNotConnectedError } from "@/features/spotify/lookups";
import { MusicError, type SongSummary } from "@/lib/music/service";
import { fake } from "../support/fake-supabase";
import { signOut, testUser } from "../support/user";

const service = vi.hoisted(() => ({ search: vi.fn() }));
vi.mock("@/features/spotify/lookups", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/spotify/lookups")>()),
  searchSongsFor: service.search,
}));

// Nothing here may reach the internet.
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("No network in unit tests"))));
});

const get = (path: string) => new NextRequest(`https://radia.test${path}`);

const summary: SongSummary = {
  id: "3n3Ppam7vgaVa1iaRUc9Lp",
  title: "Mr. Brightside",
  artists: "The Killers",
  album: "Hot Fuss",
  coverSmallUrl: "https://i.scdn.co/image/small",
  explicit: false,
};

describe("song search", () => {
  it("is for logged-in people only", async () => {
    signOut();
    const response = await searchSongs(get("/api/search?q=killers"));
    expect(response.status).toBe(401);
    expect(service.search).not.toHaveBeenCalled();
  });

  it("waits for 2 letters before asking Spotify", async () => {
    for (const q of ["", "a", "  b  "]) {
      expect(await (await searchSongs(get(`/api/search?q=${encodeURIComponent(q)}`))).json()).toEqual({ tracks: [] });
    }
    expect(await (await searchSongs(get("/api/search"))).json()).toEqual({ tracks: [] });
    expect(service.search).not.toHaveBeenCalled();
  });

  it("passes the search on, trimmed and cut to 100 characters, and lets the browser keep it for 5 minutes", async () => {
    service.search.mockResolvedValue([summary]);
    const response = await searchSongs(get(`/api/search?q=${encodeURIComponent(`  ${"k".repeat(150)}  `)}`));
    expect(service.search).toHaveBeenCalledWith(testUser.id, "k".repeat(100));
    expect(await response.json()).toEqual({ tracks: [summary] });
    expect(response.headers.get("cache-control")).toBe("private, max-age=300");
  });

  it("gives the music service's song summaries, in its order", async () => {
    const second = { ...summary, id: "Second1", title: "Somebody Told Me", coverSmallUrl: null };
    service.search.mockResolvedValue([second, summary]);
    const response = await searchSongs(get("/api/search?q=killers"));
    expect(await response.json()).toEqual({ tracks: [second, summary] });
  });

  it("says so when Spotify fails, without keeping the answer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    service.search.mockRejectedValue(new MusicError("down"));
    const response = await searchSongs(get("/api/search?q=killers"));
    expect(response.status).toBe(502);
    expect(response.headers.get("cache-control") ?? "").not.toMatch(/max-age/);
    expect(await response.json()).toEqual({ error: "Search isn’t working right now. Please try again." });
  });

  it("asks someone who hasn't connected Spotify to connect: 403 with needsSpotify, not kept", async () => {
    service.search.mockRejectedValue(new SpotifyNotConnectedError("not connected"));
    const response = await searchSongs(get("/api/search?q=killers"));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Connect your Spotify to search for songs.", needsSpotify: true });
    expect(response.headers.get("cache-control") ?? "").not.toMatch(/max-age/);
    expect(service.search).toHaveBeenCalledWith(testUser.id, "killers");
  });

  it("still waits for 2 letters for someone not connected, giving no songs and asking nobody", async () => {
    service.search.mockRejectedValue(new SpotifyNotConnectedError("not connected"));
    expect((await searchSongs(get("/api/search?q=killers"))).status).toBe(403);
    service.search.mockClear();
    const response = await searchSongs(get("/api/search?q=k"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ tracks: [] });
    expect(service.search).not.toHaveBeenCalled();
  });
});

describe("people search", () => {
  const person = (relation: string) => ({
    person_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    person_name: "Sam",
    person_photo: null,
    relation,
    connected: false,
  });

  it("is for logged-in people only", async () => {
    signOut();
    expect((await searchPeople(get("/api/people?q=sam"))).status).toBe(401);
    expect(fake().calls).toEqual([]);
  });

  it("waits for 2 letters, after tidying spaces", async () => {
    expect(await (await searchPeople(get(`/api/people?q=${encodeURIComponent(" s ")}`))).json()).toEqual({ people: [] });
    expect(fake().wasCalled("rpc:search_people")).toBe(false);
  });

  it("passes the tidied search on, cut to 50 characters", async () => {
    fake().answer("rpc:search_people", { data: [] });
    await searchPeople(get(`/api/people?q=${encodeURIComponent(`  sam   ${"s".repeat(80)}`)}`));
    expect(fake().argsOf("rpc:search_people", "rpc")).toEqual([{ p_query: `sam ${"s".repeat(80)}`.slice(0, 50) }]);
  });

  it("gives only names, photos and how you're linked, and is never kept", async () => {
    fake().answer("rpc:search_people", { data: [{ ...person("sent"), person_email: "secret@example.com" }] });
    const response = await searchPeople(get("/api/people?q=sam"));
    expect(await response.json()).toEqual({
      people: [{ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Sam", photo: null, relation: "sent", connected: false }],
    });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("leaves out anyone the database links in a way the app doesn't know", async () => {
    fake().answer("rpc:search_people", { data: [person("friend"), person("blocked")] });
    const { people } = await (await searchPeople(get("/api/people?q=sam"))).json();
    expect(people.map((found: { relation: string }) => found.relation)).toEqual(["friend"]);
  });

  it("says so when the database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:search_people", { error: { code: "XX000", message: "down" } });
    expect((await searchPeople(get("/api/people?q=sam"))).status).toBe(502);
  });
});
