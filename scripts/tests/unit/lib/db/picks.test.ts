// The data layer for picks: one by id, one person's pick for a reveal, a
// reveal's picks and a person's picks.
import { describe, expect, it } from "vitest";
import { getPick, getPickFor, listPicksByUser, listPicksForReveal } from "@/lib/db/picks";
import { expectDbError, DB_ERROR, filtersOn, newDb, orderingOn } from "./helpers";

const USER = "3f2b6c1e-8a4d-4f0e-9b7a-2c5d1e9f0a12";
const PICK_ID = "7a1c2d3e-4f50-4617-8899-aabbccddeeff";
// Sunday 6 December 2026, 1pm in Brisbane.
const REVEAL_ISO = "2026-12-06T03:00:00.000Z";

function pick(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    user_id: USER,
    reveal_at: REVEAL_ISO,
    spotify_track_id: "track",
    spotify_url: "https://open.spotify.com/track/track",
    track_name: "Song",
    artist_name: "Artist",
    album_name: "Album",
    album_art_url: null,
    album_colour: null,
    preview_url: null,
    caption: null,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("getPick", () => {
  it("reads one pick by id", async () => {
    const { fake, db } = newDb();
    fake.answer("table:picks", { data: pick(PICK_ID) });

    expect(await getPick(db, PICK_ID)).toEqual(pick(PICK_ID));
    expect(filtersOn(fake, "table:picks")).toEqual({ id: PICK_ID });
  });

  it("returns null when there's no such pick", async () => {
    const { fake, db } = newDb();

    expect(await getPick(db, PICK_ID)).toBeNull();
    expect(filtersOn(fake, "table:picks")).toEqual({ id: PICK_ID });
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer("table:picks", { error: DB_ERROR });

    await expectDbError(getPick(db, PICK_ID));
  });
});

describe("getPickFor", () => {
  it("reads a person's pick for one reveal, given as a Date", async () => {
    const { fake, db } = newDb();
    fake.answer("table:picks", { data: pick(PICK_ID) });

    expect(await getPickFor(db, USER, new Date(REVEAL_ISO))).toEqual(pick(PICK_ID));
    expect(filtersOn(fake, "table:picks")).toEqual({ user_id: USER, reveal_at: REVEAL_ISO });
  });

  it("accepts the reveal as an ISO string", async () => {
    const { fake, db } = newDb();
    fake.answer("table:picks", { data: pick(PICK_ID) });

    expect(await getPickFor(db, USER, REVEAL_ISO)).toEqual(pick(PICK_ID));
    expect(filtersOn(fake, "table:picks")).toEqual({ user_id: USER, reveal_at: REVEAL_ISO });
  });

  it("normalises a reveal string in another ISO form through toISOString", async () => {
    const { fake, db } = newDb();

    await getPickFor(db, USER, "2026-12-06T13:00:00+10:00");

    expect(filtersOn(fake, "table:picks")).toEqual({ user_id: USER, reveal_at: REVEAL_ISO });
  });

  it("returns null when the person hasn't picked for that reveal", async () => {
    const { fake, db } = newDb();

    expect(await getPickFor(db, USER, REVEAL_ISO)).toBeNull();
    expect(filtersOn(fake, "table:picks")).toEqual({ user_id: USER, reveal_at: REVEAL_ISO });
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer("table:picks", { error: DB_ERROR });

    await expectDbError(getPickFor(db, USER, REVEAL_ISO));
  });
});

describe("listPicksForReveal", () => {
  it("lists the reveal's picks, newest first", async () => {
    const { fake, db } = newDb();
    const picks = [pick("b", { created_at: "2026-12-02T00:00:00.000Z" }), pick("a")];
    fake.answer("table:picks", { data: picks });

    expect(await listPicksForReveal(db, new Date(REVEAL_ISO))).toEqual(picks);
    expect(filtersOn(fake, "table:picks")).toEqual({ reveal_at: REVEAL_ISO });
    expect(orderingOn(fake, "table:picks")).toEqual([["created_at", expect.objectContaining({ ascending: false })]]);
  });

  it("normalises a reveal string in another ISO form", async () => {
    const { fake, db } = newDb();

    await listPicksForReveal(db, "2026-12-06T13:00:00+10:00");

    expect(filtersOn(fake, "table:picks")).toEqual({ reveal_at: REVEAL_ISO });
  });

  it("returns an empty list when the database gives no data", async () => {
    const { fake, db } = newDb();
    fake.answer("table:picks", { data: null });

    expect(await listPicksForReveal(db, REVEAL_ISO)).toEqual([]);
    expect(filtersOn(fake, "table:picks")).toEqual({ reveal_at: REVEAL_ISO });
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer("table:picks", { error: DB_ERROR });

    await expectDbError(listPicksForReveal(db, REVEAL_ISO));
  });
});

describe("listPicksByUser", () => {
  it("lists a person's picks, latest reveal first", async () => {
    const { fake, db } = newDb();
    const picks = [pick("b"), pick("a", { reveal_at: "2026-11-29T03:00:00.000Z" })];
    fake.answer("table:picks", { data: picks });

    expect(await listPicksByUser(db, USER)).toEqual(picks);
    expect(filtersOn(fake, "table:picks")).toEqual({ user_id: USER });
    expect(orderingOn(fake, "table:picks")).toEqual([["reveal_at", expect.objectContaining({ ascending: false })]]);
  });

  it("returns an empty list when the database gives no data", async () => {
    const { fake, db } = newDb();
    fake.answer("table:picks", { data: null });

    expect(await listPicksByUser(db, USER)).toEqual([]);
    expect(filtersOn(fake, "table:picks")).toEqual({ user_id: USER });
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer("table:picks", { error: DB_ERROR });

    await expectDbError(listPicksByUser(db, USER));
  });
});
