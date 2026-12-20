// Searching GIPHY for the GIF picker (findGifs in src/features/gifs/actions.ts,
// a server action):
// - an empty (trimmed) search gives GIPHY's trending GIFs, otherwise it
//   searches, trimmed and cut to 50 characters;
// - it asks GIPHY with the GIPHY_API_KEY setting, rating=pg-13 and at most 24
//   results, and the key never comes back to the browser;
// - each result becomes { id, title, width, height } (the size of
//   images.fixed_width), with titles over 200 characters cut to fit, and
//   results whose ID isn't a plain GIPHY ID left out;
// - logged out, no key, GIPHY unreachable or refusing: "GIFs aren't loading
//   right now. Try again in a bit."
// fetch is stubbed: nothing reaches GIPHY.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findGifs } from "@/features/gifs/actions";
import { signOut } from "../support/user";

const KEY = "test-giphy-key-0123456789";
const NOT_LOADING = { error: "GIFs aren't loading right now. Try again in a bit." };

type GiphyResult = { id: string; title: string; images: { fixed_width: { url: string; width: string; height: string } } };

const result = (id: string, title: string, width = 200, height = 150): GiphyResult => ({
  id,
  title,
  images: {
    fixed_width: { url: `https://media.giphy.com/media/${id}/200w.gif`, width: String(width), height: String(height) },
  },
});

const fetchMock = vi.fn<typeof fetch>();

function giphyAnswers(data: GiphyResult[], status = 200) {
  fetchMock.mockImplementation(async () =>
    new Response(JSON.stringify({ data, pagination: { count: data.length }, meta: { status, msg: "OK" } }), {
      status,
      headers: { "content-type": "application/json" },
    }),
  );
}

// The address of each request made to GIPHY.
const requested = () =>
  fetchMock.mock.calls.map(([input]) => new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("GIPHY_API_KEY", KEY);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("what it asks GIPHY", () => {
  it("asks for GIPHY's trending GIFs when the search is empty", async () => {
    giphyAnswers([result("trend1", "Dance Party GIF")]);
    await findGifs("");
    const [url, ...others] = requested();
    expect(others).toEqual([]);
    expect(`${url?.origin}${url?.pathname}`).toBe("https://api.giphy.com/v1/gifs/trending");
  });

  it("treats a search of only spaces as empty, giving the trending GIFs", async () => {
    giphyAnswers([result("trend1", "Dance Party GIF")]);
    await findGifs("   \n ");
    const [url] = requested();
    expect(`${url?.origin}${url?.pathname}`).toBe("https://api.giphy.com/v1/gifs/trending");
  });

  it("searches GIPHY for the words typed, trimmed", async () => {
    giphyAnswers([result("cat1", "Cat GIF")]);
    await findGifs("  happy cat  ");
    const [url, ...others] = requested();
    expect(others).toEqual([]);
    expect(`${url?.origin}${url?.pathname}`).toBe("https://api.giphy.com/v1/gifs/search");
    expect(url?.searchParams.get("q")).toBe("happy cat");
  });

  it("cuts a search over 50 characters to its first 50", async () => {
    giphyAnswers([]);
    const long = "abcdefghij".repeat(6);
    await findGifs(long);
    const [url] = requested();
    expect(url?.searchParams.get("q")).toBe(long.slice(0, 50));
  });

  it("sends the GIPHY key, PG-13 or milder only, and asks for at most 24, for searches and trending alike", async () => {
    giphyAnswers([]);
    await findGifs("");
    await findGifs("dance");
    const urls = requested();
    expect(urls).toHaveLength(2);
    for (const url of urls) {
      expect(url.searchParams.get("api_key")).toBe(KEY);
      expect(url.searchParams.get("rating")).toBe("pg-13");
      const limit = Number(url.searchParams.get("limit"));
      expect(limit).toBeGreaterThan(0);
      expect(limit).toBeLessThanOrEqual(24);
    }
  });
});

describe("what it gives back", () => {
  it("gives each GIF's ID, title and fixed-width size, as numbers, in GIPHY's order", async () => {
    giphyAnswers([result("abc123", "Dance Party GIF", 200, 113), result("XYZ789", "Happy Cat GIF", 200, 267)]);
    expect(await findGifs("dance")).toEqual({
      gifs: [
        { id: "abc123", title: "Dance Party GIF", width: 200, height: 113 },
        { id: "XYZ789", title: "Happy Cat GIF", width: 200, height: 267 },
      ],
    });
  });

  it("gives the trending GIFs the same way", async () => {
    giphyAnswers([result("trend1", "Wave GIF", 200, 200)]);
    expect(await findGifs("")).toEqual({ gifs: [{ id: "trend1", title: "Wave GIF", width: 200, height: 200 }] });
  });

  it("leaves out results whose ID isn't a plain GIPHY ID", async () => {
    giphyAnswers([
      result("good1", "Good GIF"),
      result("../evil", "Path GIF"),
      result("https://evil.example/x", "Address GIF"),
      result("has-dash", "Dash GIF"),
      result("", "Empty GIF"),
      result("good2", "Also good GIF"),
    ]);
    expect(await findGifs("anything")).toEqual({
      gifs: [
        { id: "good1", title: "Good GIF", width: 200, height: 150 },
        { id: "good2", title: "Also good GIF", width: 200, height: 150 },
      ],
    });
  });

  it("cuts a title over 200 characters to fit", async () => {
    const long = "Very long title ".repeat(20); // 320 characters
    giphyAnswers([result("long1", long)]);
    const found = await findGifs("long");
    expect(found).toEqual({ gifs: [{ id: "long1", title: expect.any(String), width: 200, height: 150 }] });
    const title = (found as { gifs: { title: string }[] }).gifs[0]!.title;
    expect(title.length).toBeLessThanOrEqual(200);
    // What's kept is the start of the title (with or without a "…").
    const kept = title.replace(/…$/, "").trimEnd();
    expect(long.startsWith(kept)).toBe(true);
    expect(kept.length).toBeGreaterThan(150);
  });

  it("gives at most 24 GIFs, even if GIPHY sends more", async () => {
    giphyAnswers(Array.from({ length: 30 }, (_, index) => result(`many${index}`, `GIF ${index}`)));
    const found = await findGifs("many");
    expect(found).toEqual({ gifs: expect.any(Array) });
    const gifs = (found as { gifs: unknown[] }).gifs;
    expect(gifs).toHaveLength(24);
  });

  it("gives an empty list when GIPHY finds nothing", async () => {
    giphyAnswers([]);
    expect(await findGifs("qwzxqwzxqwzx")).toEqual({ gifs: [] });
    expect(requested()).toHaveLength(1);
  });

  it("never gives the GIPHY key back", async () => {
    giphyAnswers([result("abc123", "Dance Party GIF")]);
    const found = await findGifs("dance");
    expect(found).toEqual({ gifs: [{ id: "abc123", title: "Dance Party GIF", width: 200, height: 150 }] });
    expect(JSON.stringify(found)).not.toContain(KEY);
  });
});

describe("when GIFs can't load", () => {
  it("refuses logged-out visitors with the message, without asking GIPHY", async () => {
    signOut();
    giphyAnswers([result("abc123", "Dance Party GIF")]);
    expect(await findGifs("dance")).toEqual(NOT_LOADING);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("gives the message when no GIPHY key is set yet", async () => {
    vi.stubEnv("GIPHY_API_KEY", "");
    giphyAnswers([result("abc123", "Dance Party GIF")]);
    expect(await findGifs("dance")).toEqual(NOT_LOADING);
    expect(await findGifs("")).toEqual(NOT_LOADING);
  });

  it("gives the message when GIPHY can't be reached", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    expect(await findGifs("dance")).toEqual(NOT_LOADING);
    expect(await findGifs("")).toEqual(NOT_LOADING);
  });

  it("gives the message when GIPHY refuses (the hourly limit, say)", async () => {
    giphyAnswers([], 429);
    expect(await findGifs("dance")).toEqual(NOT_LOADING);
    giphyAnswers([], 403);
    expect(await findGifs("")).toEqual(NOT_LOADING);
    giphyAnswers([], 500);
    expect(await findGifs("dance")).toEqual(NOT_LOADING);
  });

  it("never puts the key in the message", async () => {
    fetchMock.mockRejectedValue(new Error(`request to https://api.giphy.com/v1/gifs/search?api_key=${KEY} failed`));
    const found = await findGifs("dance");
    expect(found).toEqual(NOT_LOADING);
    expect(JSON.stringify(found)).not.toContain(KEY);
  });
});
