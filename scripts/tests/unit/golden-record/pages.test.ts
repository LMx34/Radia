// Golden records on the Feed, a post's own page and a profile, each drawn for
// real from a pretend database (../reactions/database.ts). How they're loaded
// is left open: the database holds them both in their own table and with each
// pick. PostCard and GoldenRecordChoice are the real ones, watched to see what
// they're given.
import { createElement, type ComponentProps } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GoldenRecordChoice } from "@/features/golden-record/choice";
import type { Post } from "@/features/posts/card";
import { all, parse, wordsOf, type Node } from "../admin/outline";
import { database } from "../reactions/database";
import { ALEX, COVER, GHOST, RILEY, SAM, YOU } from "../reactions/people";
import { signIn } from "../support/user";
import { goldenOf } from "./kit";

const given = vi.hoisted(() => ({ posts: [] as unknown[], choices: [] as unknown[] }));
vi.mock("@/features/posts/card", async (original) => {
  const real = await original<typeof import("@/features/posts/card")>();
  const { createElement: draw } = await import("react");
  return {
    ...real,
    PostCard: (props: ComponentProps<typeof real.PostCard>) => {
      given.posts.push(props.post);
      return draw(real.PostCard, props);
    },
  };
});
vi.mock("@/features/golden-record/choice", async (original) => {
  const real = await original<typeof import("@/features/golden-record/choice")>();
  const { createElement: draw } = await import("react");
  return {
    ...real,
    GoldenRecordChoice: (props: ComponentProps<typeof GoldenRecordChoice>) => {
      given.choices.push(props.current);
      return draw(real.GoldenRecordChoice, props);
    },
  };
});
vi.mock("@/lib/supabase/server", () => import("../reactions/database"));
vi.mock("next/link", async () => ({ default: (await import("../reactions/stand-ins")).Link }));
vi.mock("next/image", async () => ({ default: (await import("../reactions/stand-ins")).Picture }));
vi.mock("next/navigation", async () => (await import("../reactions/stand-ins")).navigation);
vi.mock("next/font/google", () => ({ Bebas_Neue: () => ({ className: "bebas", style: {} }) }));

const { default: FeedPage } = await import("@/app/(app)/feed/page");
const { default: PostPage } = await import("@/app/(app)/posts/[id]/page");
const { default: ProfilePage } = await import("@/app/(app)/people/[id]/page");

const WEEK = 7 * 24 * 60 * 60 * 1000;
const FIRST = Date.parse("2027-01-03T03:00:00Z"); // the reveal golden records start at
const SECOND = FIRST + WEEK;
const iso = (time: number) => new Date(time).toISOString();
// As Supabase writes them, to the microsecond and with an offset.
const stamp = (time: number) => iso(time).replace(".000Z", "+00:00");

const THEO = { id: "12121212-1212-4121-8121-121212121212", name: "Theo", photo: null };
const MIA = { id: "34343434-3434-4343-8343-343434343434", name: "Mia", photo: "mia/face.jpg" };
const THEOS = "aaaaaaaa-0000-4000-8000-000000000001";
const MIAS = "aaaaaaaa-0000-4000-8000-000000000002";
const YOURS = "aaaaaaaa-0000-4000-8000-000000000003";
const OLD = "aaaaaaaa-0000-4000-8000-000000000004"; // Theo's, the week before the rest
const NEXT = "aaaaaaaa-0000-4000-8000-000000000005"; // yours, not revealed yet

type Person = { id: string; name: string | null; photo: string | null };
const profile = ({ name, photo }: Person) => (name === null ? null : { display_name: name, avatar_url: photo });
type Given = { by: Person; minutes: number }; // how long after the reveal it was given
const PICKS: { id: string; by: Person; reveal: number }[] = [
  { id: THEOS, by: THEO, reveal: SECOND },
  { id: MIAS, by: MIA, reveal: SECOND },
  { id: YOURS, by: YOU, reveal: SECOND },
  { id: OLD, by: THEO, reveal: FIRST },
  { id: NEXT, by: YOU, reveal: SECOND + WEEK },
];

// The picks, who (that you can see) gave each a golden record, and the totals.
function hold(golden: Record<string, Given[]>, totals: Record<string, number>, shift = 0) {
  const rowsFor = (pick: (typeof PICKS)[number]) =>
    (golden[pick.id] ?? []).map(({ by, minutes }) => ({
      user_id: by.id,
      pick_id: pick.id,
      reveal_at: stamp(pick.reveal + shift),
      chosen_at: stamp(pick.reveal + shift + minutes * 60_000),
      profiles: profile(by),
      picks: { id: pick.id, user_id: pick.by.id, reveal_at: stamp(pick.reveal + shift), profiles: profile(pick.by) },
    }));
  database.holds("golden_records", PICKS.flatMap(rowsFor));
  database.holds(
    "picks",
    PICKS.map((pick, index) => ({
      id: pick.id,
      user_id: pick.by.id,
      created_at: stamp(pick.reveal + shift - (100 - index) * 60_000),
      reveal_at: stamp(pick.reveal + shift),
      spotify_track_id: "track",
      track_name: "HUMBLE.",
      artist_name: "Kendrick Lamar",
      album_name: "DAMN.",
      album_art_url: COVER,
      album_colour: null,
      spotify_url: "https://open.spotify.com/track/x",
      preview_url: null,
      music: null,
      caption: null,
      profiles: profile(pick.by),
      comments: [],
      likes: [],
      golden_records: rowsFor(pick),
    })),
  );
  database.gives("golden_record_counts", Object.entries(totals).map(([pick_id, golden_records]) => ({ pick_id, golden_records })));
}

async function draw(Page: unknown, props: Record<string, unknown>): Promise<Node> {
  given.posts.length = 0;
  given.choices.length = 0;
  const stream = await renderToReadableStream(createElement(Page as never, props as never), {
    onError: () => {},
    progressiveChunkSize: Number.MAX_SAFE_INTEGER, // nothing sent separately
  });
  await stream.allReady;
  return parse(await new Response(stream).text());
}
const drawFeed = () => draw(FeedPage, { searchParams: Promise.resolve({}) });
const drawPost = (id: string) => draw(PostPage, { params: Promise.resolve({ id }) });
const drawProfile = (id: string) => draw(ProfilePage, { params: Promise.resolve({ id }) });
const goldenGiven = (id: string) => (given.posts as Post[]).find((post) => post.id === id)?.golden;
const person = ({ id, name, photo }: Person) => ({ id, name, photo });

const SAM_THEN_YOU_THEN_RILEY: Given[] = [
  { by: YOU, minutes: 60 },
  { by: SAM, minutes: 30 },
  { by: RILEY, minutes: 90 },
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(SECOND + 3 * 60 * 60_000);
  vi.stubGlobal("fetch", async () => Promise.reject(new Error("No network in unit tests")));
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  signIn({ photo: YOU.photo });
  database.reset();
  database.gives("my_preferences", { goldenRecordIntro: "seen" });
  database.holds("profiles", [THEO, YOU].map((one) => ({ id: one.id, ...profile(one), created_at: stamp(FIRST - 9 * WEEK) })));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the Feed", () => {
  it("gives each post its total and who gave one, newest first, and your choice", async () => {
    hold({ [THEOS]: SAM_THEN_YOU_THEN_RILEY, [YOURS]: [{ by: SAM, minutes: 5 }, { by: GHOST, minutes: 9 }] }, { [THEOS]: 5, [MIAS]: 0, [YOURS]: 2 });
    const page = await drawFeed();
    expect(goldenGiven(THEOS)).toEqual({ count: 5, givers: [RILEY, YOU, SAM].map(person), canChange: true });
    expect(goldenGiven(MIAS)).toEqual({ count: 0, givers: [], canChange: true });
    expect(goldenGiven(YOURS)).toMatchObject({ count: 2, givers: [GHOST, SAM].map(person) });
    expect(given.choices).toEqual([{ pickId: THEOS, author: "Theo" }]);
    expect(goldenOf(page, THEOS)).toEqual({ button: "chosen", count: "5", border: true });
    expect(goldenOf(page, MIAS)).toEqual({ button: "not chosen", count: null, border: false });
    expect(goldenOf(page, YOURS)).toEqual({ button: null, count: "2", border: false });
  });

  it("says you've no golden record when you haven't given one this week", async () => {
    hold({ [OLD]: [{ by: YOU, minutes: 5 }], [THEOS]: [{ by: SAM, minutes: 5 }] }, { [THEOS]: 1, [OLD]: 1 });
    const page = await drawFeed();
    expect(given.choices).toEqual([null]);
    expect(goldenOf(page, THEOS)).toEqual({ button: "not chosen", count: "1", border: false });
  });

  it("starts at exactly 1pm in Brisbane on 3 January, and not a second before", async () => {
    const golden = { [THEOS]: [{ by: SAM, minutes: 0 }], [OLD]: [{ by: SAM, minutes: 0 }] };
    hold(golden, { [THEOS]: 1, [OLD]: 1 }, -WEEK); // OLD is now the 27 December week's
    vi.setSystemTime(FIRST - 1000);
    expect(goldenOf(await drawFeed(), OLD)).toEqual({ button: null, count: null, border: false });
    vi.setSystemTime(FIRST);
    expect(goldenOf(await drawFeed(), THEOS)).toEqual({ button: "not chosen", count: "1", border: false });
  });

  it("still shows its posts, without numbers, when the counts can't be loaded", async () => {
    hold({ [THEOS]: [{ by: SAM, minutes: 5 }] }, { [THEOS]: 1 });
    expect(goldenOf(await drawFeed(), THEOS).count).toBe("1");
    database.fail("golden_record_counts");
    const page = await drawFeed();
    expect(all(page, "article")).toHaveLength(3);
    expect(all(page, (one) => "data-golden-count" in one.attributes)).toEqual([]);
  });
});

describe("a post's own page", () => {
  it("has the button, the number and who gave one in the latest week", async () => {
    hold({ [THEOS]: SAM_THEN_YOU_THEN_RILEY }, { [THEOS]: 3 });
    const page = await drawPost(THEOS);
    expect(goldenGiven(THEOS)).toEqual({ count: 3, givers: [RILEY, YOU, SAM].map(person), canChange: true });
    expect(given.choices).toEqual([{ pickId: THEOS, author: "Theo" }]);
    expect(goldenOf(page, THEOS)).toEqual({ button: "chosen", count: "3", border: true });
  });

  it("knows your choice when it's another post, so moving it can say where from", async () => {
    hold({ [THEOS]: [{ by: YOU, minutes: 5 }] }, { [THEOS]: 1, [MIAS]: 0 });
    const page = await drawPost(MIAS);
    expect(given.choices).toEqual([{ pickId: THEOS, author: "Theo" }]);
    expect(goldenOf(page, MIAS)).toEqual({ button: "not chosen", count: null, border: false });
  });

  it("can't be changed for an earlier week, but keeps the number and your border", async () => {
    hold({ [OLD]: [{ by: YOU, minutes: 5 }, { by: ALEX, minutes: 6 }], [THEOS]: [] }, { [OLD]: 2 });
    const page = await drawPost(OLD);
    expect(goldenGiven(OLD)).toEqual({ count: 2, givers: [ALEX, YOU].map(person), canChange: false });
    expect(goldenOf(page, OLD)).toEqual({ button: null, count: "2", border: true });
  });

  it("closes at the next reveal exactly", async () => {
    hold({ [OLD]: [{ by: SAM, minutes: 5 }] }, { [OLD]: 1 });
    vi.setSystemTime(SECOND - 1000);
    expect(goldenOf(await drawPost(OLD), OLD)).toEqual({ button: "not chosen", count: "1", border: false });
    vi.setSystemTime(SECOND);
    expect(goldenOf(await drawPost(OLD), OLD)).toEqual({ button: null, count: "1", border: false });
  });

  it("shows nothing about golden records on your own pick before its reveal", async () => {
    hold({ [NEXT]: [{ by: SAM, minutes: -60 }], [YOURS]: [{ by: SAM, minutes: 5 }] }, { [NEXT]: 1, [YOURS]: 1 });
    expect(goldenOf(await drawPost(YOURS), YOURS).count).toBe("1");
    expect(goldenOf(await drawPost(NEXT), NEXT)).toEqual({ button: null, count: null, border: false });
  });

  it("still shows the post when the counts can't be loaded", async () => {
    hold({ [THEOS]: [{ by: SAM, minutes: 5 }] }, { [THEOS]: 1 });
    expect(goldenOf(await drawPost(THEOS), THEOS).count).toBe("1");
    database.fail("golden_record_counts");
    expect(goldenOf(await drawPost(THEOS), THEOS).count).toBeNull();
  });
});

describe("who gave one, when you aren't connected to them", () => {
  // Nobody's profile but your people's can be read with their golden record;
  // people_cards() gives everyone's name, photo and link to you.
  const STRANGER = { id: "56785678-5678-4678-8678-567856785678", name: "Casey", photo: "casey/face.jpg" };
  const hidden = { ...STRANGER, name: null, photo: null };
  const cards = [
    { person_id: STRANGER.id, person_name: "Casey", person_photo: STRANGER.photo, relation: "none" },
    { person_id: SAM.id, person_name: "Sam", person_photo: SAM.photo, relation: "friend" },
  ];
  const DRAWN = [
    ["the Feed", drawFeed],
    ["the post's own page", () => drawPost(THEOS)],
  ] as const;
  beforeEach(() => {
    hold({ [THEOS]: [{ by: SAM, minutes: 5 }, { by: hidden, minutes: 9 }] }, { [THEOS]: 2 });
    database.gives("people_cards", ({ person_ids }: { person_ids: string[] }) => cards.filter((card) => person_ids.includes(card.person_id)));
  });

  it.each(DRAWN)("%s has their name and photo, and how you're linked to each", async (_, drawIt) => {
    await drawIt();
    expect(goldenGiven(THEOS)!.givers).toEqual([{ ...STRANGER, relation: "none" }, { ...person(SAM), relation: "friend" }]);
  });

  it.each(DRAWN)("%s still has the post and its golden records when names can't be loaded", async (_, drawIt) => {
    await drawIt();
    expect(goldenGiven(THEOS)!.givers.map(({ name }) => name)).toEqual(["Casey", "Sam"]);
    database.fail("people_cards");
    expect(goldenOf(await drawIt(), THEOS).count).toBe("2");
    expect(goldenGiven(THEOS)!.givers.map(({ name }) => name)).toEqual([null, "Sam"]);
  });
});

describe("a profile's grid", () => {
  const cover = (page: Node, pickId: string) => {
    const [link] = all(page, (one) => one.tag === "a" && one.attributes.href === `/posts/${pickId}`);
    const spoken = all(link!, (one) => (one.attributes.class ?? "").split(" ").includes("sr-only")).map(wordsOf).join(" ");
    return {
      spoken,
      pictures: all(link!, "svg").length,
      // Everything drawn on it but the date it was revealed.
      words: wordsOf(link!).replace(spoken, "").replace(/\d+ Jan/, "").trim(),
    };
  };

  it("has a gold record on each pick that got one, with the number from two up, and says so", async () => {
    hold({}, { [THEOS]: 3, [OLD]: 1 });
    const page = await drawProfile(THEO.id);
    expect(cover(page, THEOS).spoken).toBe("HUMBLE. by Kendrick Lamar, 3 golden records");
    expect(cover(page, OLD).spoken).toBe("HUMBLE. by Kendrick Lamar, 1 golden record");
    expect(cover(page, THEOS).pictures).toBeGreaterThan(0);
    expect(cover(page, OLD).pictures).toBeGreaterThan(0);
    expect(cover(page, THEOS).words).toBe("3");
    expect(cover(page, OLD).words).toBe("");
  });

  it("says it with the other counts", async () => {
    hold({}, { [THEOS]: 2, [OLD]: 0 });
    database.gives("post_counts", [{ pick_id: THEOS, likes: 4, listeners: 0, comments: 1 }]);
    const page = await drawProfile(THEO.id);
    const { spoken } = cover(page, THEOS);
    for (const said of ["4 likes", "1 comment", "2 golden records"]) expect(spoken).toContain(said);
    expect(cover(page, OLD)).toMatchObject({ spoken: "HUMBLE. by Kendrick Lamar", pictures: 0 });
  });

  it("still shows the picks when golden records can't be loaded", async () => {
    hold({}, { [THEOS]: 2 });
    expect(cover(await drawProfile(THEO.id), THEOS).spoken).toContain("2 golden records");
    database.fail("golden_record_counts");
    expect(cover(await drawProfile(THEO.id), THEOS)).toMatchObject({ spoken: "HUMBLE. by Kendrick Lamar", pictures: 0 });
  });
});
