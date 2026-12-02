// The two searches the app calls from the browser: songs on Spotify
// (src/app/api/search/route.ts) and people by name
// (src/app/api/people/route.ts).
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as searchPeople } from "@/app/api/people/route";
import { GET as searchSongs } from "@/app/api/search/route";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";

const spotify = vi.hoisted(() => ({ searchTracks: vi.fn() }));
vi.mock("@/features/pick/spotify", () => spotify);

const get = (path: string) => new NextRequest(`https://radia.test${path}`);

describe("song search", () => {
  it("is for logged-in people only", async () => {
    signOut();
    const response = await searchSongs(get("/api/search?q=killers"));
    expect(response.status).toBe(401);
    expect(spotify.searchTracks).not.toHaveBeenCalled();
  });

  it("waits for 2 letters before asking Spotify", async () => {
    for (const q of ["", "a", "  b  "]) {
      expect(await (await searchSongs(get(`/api/search?q=${encodeURIComponent(q)}`))).json()).toEqual({ tracks: [] });
    }
    expect(await (await searchSongs(get("/api/search"))).json()).toEqual({ tracks: [] });
    expect(spotify.searchTracks).not.toHaveBeenCalled();
  });

  it("passes the search on, trimmed and cut to 100 characters, and lets the browser keep it for 5 minutes", async () => {
    spotify.searchTracks.mockResolvedValue([{ id: "x" }]);
    const response = await searchSongs(get(`/api/search?q=${encodeURIComponent(`  ${"k".repeat(150)}  `)}`));
    expect(spotify.searchTracks).toHaveBeenCalledWith("k".repeat(100));
    expect(await response.json()).toEqual({ tracks: [{ id: "x" }] });
    expect(response.headers.get("cache-control")).toBe("private, max-age=300");
  });

  it("says so when Spotify fails, without keeping the answer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    spotify.searchTracks.mockRejectedValue(new Error("down"));
    const response = await searchSongs(get("/api/search?q=killers"));
    expect(response.status).toBe(502);
    expect(response.headers.get("cache-control") ?? "").not.toMatch(/max-age/);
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
