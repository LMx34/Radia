// Giving a golden record on screen: the record button, the number beside it,
// who gave one, and the gold border (src/features/golden-record/choice.tsx and
// the post card). Saving is faked (actions.test.ts has its
// tests), and the real cards are drawn and tapped (see ./kit.ts).
import { createElement, type ComponentProps, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setGoldenRecord } from "@/features/golden-record/actions";
import { GoldenRecordChoice } from "@/features/golden-record/choice";
import { PostCard, type Post } from "@/features/posts/card";
import { all, wordsOf, type Node } from "../admin/outline";
import { ALEX, CASEY, GHOST, NOW, post, RILEY, SAM, YOU } from "../reactions/people";
import { waiting } from "../reactions/screen";
import { goldenOf, inPost, isCount, isRecord, newPhone, openPage, type Phone } from "./kit";

vi.mock("react", async (original) => (await import("./kit")).withEffects(await original()));
vi.mock("react-dom", async (original) => ({
  ...(await original<typeof import("react-dom")>()),
  flushSync: (callback: () => unknown) => callback(),
  createPortal: (children: ReactNode) => children,
}));
vi.mock("next/link", async () => ({ default: (await import("../reactions/stand-ins")).Link }));
vi.mock("next/image", async () => ({ default: (await import("../reactions/stand-ins")).Picture }));
vi.mock("next/navigation", async () => (await import("../reactions/stand-ins")).navigation);
vi.mock("@/components/bottom-sheet", async () => (await import("../reactions/stand-ins")).bottomSheet);
vi.mock("@/components/confirm-sheet", async () => (await import("../reactions/stand-ins")).confirmSheet);
vi.mock("@/features/posts/actions", () => ({ postComment: vi.fn(), removeComment: vi.fn(), setLike: vi.fn() }));
vi.mock("@/features/golden-record/actions", () => ({ setGoldenRecord: vi.fn(), saveGoldenIntroSeen: vi.fn() }));
const save = vi.mocked(setGoldenRecord);

const COULDNT_SAVE = "Couldn’t save that. Please try again.";
const THEOS = "aaaaaaaa-0000-4000-8000-000000000001";
const MIAS = "aaaaaaaa-0000-4000-8000-000000000002";
const YOURS = "aaaaaaaa-0000-4000-8000-000000000003";
type Golden = NonNullable<Post["golden"]>;
type Current = { pickId: string; author: string } | null;

const by = (id: string, name: string, golden: Partial<Golden> | undefined, changes: Partial<Post> = {}): Post =>
  post({ id, authorId: id, authorName: name, golden: golden && { count: 0, givers: [], canChange: true, ...golden }, ...changes });
const theos = (golden: Partial<Golden> = {}) => by(THEOS, "Theo", golden);
const mias = (golden: Partial<Golden> = {}) => by(MIAS, "Mia", golden);
const yours = (golden: Partial<Golden> = {}) => by(YOURS, YOU.name, golden, { isYou: true, authorId: YOU.id });

let phone: Phone;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  phone = newPhone();
  save.mockReset();
  save.mockResolvedValue({ ok: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// The posts that share one choice, as the page gives them. `give` is the
// page's fresh data after a save.
async function open(posts: Post[], current: Current = null, lights = false) {
  let given = { posts, current };
  const page = await openPage(phone, () =>
    createElement(
      GoldenRecordChoice,
      { current: given.current } as ComponentProps<typeof GoldenRecordChoice>,
      given.posts.map((one) => createElement(PostCard, { key: one.id, post: one, lights })),
    ),
  );
  return {
    ...page,
    of: (pickId: string) => goldenOf(page.tree(), pickId),
    record: (pickId: string) => page.tap([inPost(pickId), isRecord], "the record button"),
    number: (pickId: string) => page.tap([inPost(pickId), isCount], "the number of golden records"),
    wordsOn: (pickId: string) => wordsOf(article(page.tree(), pickId)),
    fresh: (next: typeof given) => void (given = next),
  };
}
const article = (tree: Node, pickId: string) => all(tree, (one) => one.tag === "article" && one.attributes["data-post"] === pickId)[0]!;
const sheet = (tree: Node) => all(tree, (one) => one.attributes["data-sheet"] === "Golden records");
const pictures = (node: Node) => all(node, "svg").length;
const moved = (from: string) => `Your golden record moved here from ${from}’s pick.`;

// How far a button's tap area reaches, from its classes: its own size, or what
// it holds (`content` px each way) with its padding, or an invisible
// before:/after: layer that's larger. 0 for a button that isn't there.
function tapArea(button: Node | undefined, content: number) {
  const classes = (button?.attributes.class ?? "").split(" ");
  const px = (names: string, from = "") =>
    classes.flatMap((one) => {
      const found = new RegExp(`^${from}(?:${names})-(?:\\[(\\d+(?:\\.\\d+)?)px\\]|(\\d+(?:\\.\\d+)?))$`).exec(one);
      return found ? [Number(found[1] ?? Number(found[2]) * 4)] : [];
    });
  const total = (sizes: number[]) => sizes.reduce((sum, one) => sum + one, 0);
  const reach = (size: string, axis: string, start: string, end: string) => {
    if (!button) return 0;
    const padding = total([...px(`p|p${axis}`).map((one) => one * 2), ...px(`p${start[0]}|p${end[0]}`)]);
    const own = Math.max(content + padding, ...px(`(?:min-)?(?:size|${size})`));
    const layer = "(?:before|after):";
    const outset = total([...px(`-inset|-inset-${axis}`, layer).map((one) => one * 2), ...px(`-${start}|-${end}`, layer)]);
    return Math.max(own + outset, ...px(`(?:min-)?(?:size|${size})`, layer));
  };
  return { height: reach("h", "y", "top", "bottom"), width: reach("w", "x", "left", "right") };
}

describe("the record button", () => {
  it("comes straight after the comment button: heart, comment, record, Spotify", async () => {
    const page = await open([theos()]);
    const actions = all(article(page.tree(), THEOS), (one) => "data-action" in one.attributes).map((one) => one.attributes["data-action"]);
    expect(actions).toEqual(["like", "comments", "golden-record", "spotify"]);
  });

  it("isn't on a post without golden records, which is before the first week", async () => {
    const page = await open([by(THEOS, "Theo", undefined), mias()]);
    expect([page.of(THEOS), page.of(MIAS)]).toEqual([
      { button: null, count: null, border: false },
      { button: "not chosen", count: null, border: false },
    ]);
  });

  it("is at least 44px each way", async () => {
    const page = await open([theos()]);
    const [button] = all(page.tree(), (one) => one.attributes["data-action"] === "golden-record");
    expect(tapArea(button, 24).height).toBeGreaterThanOrEqual(44);
    expect(tapArea(button, 24).width).toBeGreaterThanOrEqual(44);
  });
});

describe("giving one", () => {
  it("is yours at once, while it saves: pressed, one more, and the gold border", async () => {
    const saving = waiting<{ ok: boolean }>();
    save.mockReturnValue(saving.promise);
    const page = await open([theos({ count: 2, givers: [SAM] }), mias({ count: 1, givers: [ALEX] })]);
    expect(page.of(THEOS)).toEqual({ button: "not chosen", count: "2", border: false });
    await page.record(THEOS);
    expect(save.mock.calls).toEqual([[THEOS, true]]);
    expect(page.of(THEOS)).toEqual({ button: "chosen", count: "3", border: true });
    expect(page.of(MIAS)).toEqual({ button: "not chosen", count: "1", border: false });
    expect(page.words()).not.toContain("Your golden record moved");
  });

  it("stays once it's saved and the page has its fresh data", async () => {
    const saving = waiting<{ ok: boolean }>();
    save.mockReturnValue(saving.promise);
    const page = await open([theos(), mias()]);
    await page.record(THEOS);
    page.fresh({ posts: [theos({ count: 1, givers: [YOU] }), mias()], current: { pickId: THEOS, author: "Theo" } });
    saving.finish({ ok: true });
    await page.settle();
    expect(page.of(THEOS)).toEqual({ button: "chosen", count: "1", border: true });
    expect(page.words()).not.toContain(COULDNT_SAVE);
  });

  it("turns the icon gold", async () => {
    const draw = async (current: Current) => {
      const [button] = all((await open([theos({ count: 1, givers: [YOU] })], current)).tree(), (one) => one.attributes["data-action"] === "golden-record");
      return { pressed: button?.attributes["aria-pressed"], looks: JSON.stringify([button?.attributes.class, button?.children]) };
    };
    const [chosen, not] = [await draw({ pickId: THEOS, author: "Theo" }), await draw(null)];
    expect([chosen.pressed, not.pressed]).toEqual(["true", "false"]);
    expect(chosen.looks).not.toBe(not.looks);
  });
});

describe("moving it", () => {
  const current = { pickId: THEOS, author: "Theo" };
  const posts = () => [theos({ count: 2, givers: [YOU, SAM] }), mias({ count: 1, givers: [ALEX] })];

  it("takes the border and one from the old post, and gives both to the new one, at once", async () => {
    save.mockReturnValue(new Promise(() => {}));
    const page = await open(posts(), current);
    expect(page.of(THEOS)).toEqual({ button: "chosen", count: "2", border: true });
    await page.record(MIAS);
    expect(save.mock.calls).toEqual([[MIAS, true]]);
    expect(page.of(THEOS)).toEqual({ button: "not chosen", count: "1", border: false });
    expect(page.of(MIAS)).toEqual({ button: "chosen", count: "2", border: true });
  });

  it("shows no number on the old post when yours was its only one", async () => {
    save.mockReturnValue(new Promise(() => {}));
    const page = await open([theos({ count: 1, givers: [YOU] }), mias()], current);
    await page.record(MIAS);
    expect(page.of(THEOS).count).toBeNull();
    expect(page.of(MIAS).count).toBe("1");
  });

  it("says where it moved from on the new post, for a few seconds", async () => {
    const page = await open(posts(), current);
    await page.record(MIAS);
    page.fresh({ posts: [theos({ count: 1, givers: [SAM] }), mias({ count: 2, givers: [YOU, ALEX] })], current: { pickId: MIAS, author: "Mia" } });
    await page.settle();
    await page.wait(1000);
    expect(page.wordsOn(MIAS)).toContain(moved("Theo"));
    expect(page.wordsOn(THEOS)).not.toContain("Your golden record moved");
    await page.wait(9000);
    expect(page.words()).not.toContain("Your golden record moved");
    expect(page.of(MIAS).border).toBe(true);
  });

  it("names the post it came from when that isn't on the page", async () => {
    save.mockReturnValue(new Promise(() => {}));
    const page = await open([mias()], current);
    await page.record(MIAS);
    expect(page.of(MIAS)).toEqual({ button: "chosen", count: "1", border: true });
    expect(page.wordsOn(MIAS)).toContain(moved("Theo"));
  });

  it("still leaves exactly one when two posts are tapped in quick succession", async () => {
    save.mockReturnValue(new Promise(() => {}));
    const page = await open([theos(), mias()]);
    await page.record(THEOS);
    await page.record(MIAS);
    expect(page.of(THEOS)).toEqual({ button: "not chosen", count: null, border: false });
    expect(page.of(MIAS)).toEqual({ button: "chosen", count: "1", border: true });
  });
});

describe("taking it back", () => {
  it("leaves you with none, at once", async () => {
    save.mockReturnValue(new Promise(() => {}));
    const page = await open([theos({ count: 2, givers: [YOU, SAM] }), mias()], { pickId: THEOS, author: "Theo" });
    await page.record(THEOS);
    expect(save.mock.calls).toEqual([[THEOS, false]]);
    expect(page.of(THEOS)).toEqual({ button: "not chosen", count: "1", border: false });
    expect(page.of(MIAS)).toEqual({ button: "not chosen", count: null, border: false });
    expect(page.words()).not.toContain("Your golden record moved");
  });
});

describe("when it can't be saved", () => {
  const offline = async () => Promise.reject(new Error("offline"));
  const refused = async () => ({ ok: false });

  it.each([
    ["the server says no", refused],
    ["the phone is offline", offline],
  ])("puts a new one back, and says so, when %s", async (_, answer) => {
    save.mockImplementation(answer);
    const page = await open([theos({ count: 2, givers: [SAM] })]);
    await page.record(THEOS);
    await page.settle();
    expect(page.words()).toContain(COULDNT_SAVE);
    expect(page.of(THEOS)).toEqual({ button: "not chosen", count: "2", border: false });
  });

  it("puts a moved one back where it was", async () => {
    save.mockImplementation(refused);
    const page = await open([theos({ count: 1, givers: [YOU] }), mias({ count: 4, givers: [] })], { pickId: THEOS, author: "Theo" });
    await page.record(MIAS);
    await page.settle();
    expect(page.words()).toContain(COULDNT_SAVE);
    expect(page.of(THEOS)).toEqual({ button: "chosen", count: "1", border: true });
    expect(page.of(MIAS)).toEqual({ button: "not chosen", count: "4", border: false });
    expect(page.words()).not.toContain("Your golden record moved");
  });

  it("gives back one you'd taken back", async () => {
    save.mockImplementation(refused);
    const page = await open([theos({ count: 1, givers: [YOU] })], { pickId: THEOS, author: "Theo" });
    await page.record(THEOS);
    await page.settle();
    expect(page.words()).toContain(COULDNT_SAVE);
    expect(page.of(THEOS)).toEqual({ button: "chosen", count: "1", border: true });
  });
});

describe("the gold border", () => {
  it("is only on your own choice, not on posts others gave theirs to", async () => {
    const page = await open([theos({ count: 5, givers: [SAM, RILEY] }), mias({ count: 1, givers: [YOU] }), yours({ count: 3, givers: [SAM] })], {
      pickId: MIAS,
      author: "Mia",
    });
    expect([THEOS, MIAS, YOURS].map((id) => page.of(id).border)).toEqual([false, true, false]);
  });

  it("goes round the whole post at New Year, with the dotted tinsel only round its cover", async () => {
    const page = await open([theos({ count: 1, givers: [YOU] })], { pickId: THEOS, author: "Theo" }, true);
    const card = article(page.tree(), THEOS);
    expect("data-golden" in card.attributes).toBe(true);
    const dotted = (node: Node) => all(node, (one) => /border-(dotted|dashed)/.test(one.attributes.class ?? "")).length;
    const [cover] = all(card, (one) => "data-cover" in one.attributes);
    expect(dotted(cover!)).toBeGreaterThan(0);
    expect(dotted(card)).toBe(dotted(cover!));
    expect(card.attributes.class).not.toMatch(/border-(dotted|dashed)/);
  });

  it("moves nothing for people who've asked for less motion", async () => {
    save.mockReturnValue(new Promise(() => {}));
    const page = await open([theos(), mias({ count: 1, givers: [YOU] })], { pickId: MIAS, author: "Mia" });
    await page.record(THEOS);
    expect(page.of(THEOS).border).toBe(true);
    const moving = all(page.tree(), () => true).flatMap((one) => (one.attributes.class ?? "").split(" ").filter((name) => /(^|:)animate-/.test(name)));
    expect(moving.filter((name) => !/motion-(safe|reduce):/.test(name) && !name.endsWith("animate-none"))).toEqual([]);
  });
});

describe("who gave one", () => {
  const listed = (tree: Node) => all(sheet(tree)[0]!, "li").map(wordsOf);

  it("opens a “Golden records” sheet from the number, newest first, with nothing about people you're not connected to", async () => {
    const page = await open([theos({ count: 5, givers: [RILEY, YOU, SAM] })], { pickId: THEOS, author: "Theo" });
    await page.number(THEOS);
    expect(sheet(page.tree())).toHaveLength(1);
    const words = wordsOf(sheet(page.tree())[0]!);
    expect(words).toMatch(/Riley.*You.*Sam/);
    expect(words).not.toContain("not connected");
    expect(listed(page.tree())).toHaveLength(3);
  });

  it("names, links and marks everyone who isn't your friend, a group-mate included, and nobody else", async () => {
    const givers = [{ ...RILEY, relation: "none" as const }, { ...CASEY, relation: "sent" as const }, YOU, { ...SAM, relation: "friend" as const }];
    const page = await open([theos({ count: 4, givers })], { pickId: THEOS, author: "Theo" });
    await page.number(THEOS);
    const marked = all(sheet(page.tree())[0]!, (one) => "data-not-friend" in one.attributes);
    expect(marked.map(wordsOf)).toEqual([expect.stringContaining("Riley"), expect.stringContaining("Casey")]);
    for (const row of marked) expect(JSON.stringify(row)).toMatch(/not a friend/i);
    for (const person of givers) {
      const name = person.id === YOU.id ? "You" : person.name!;
      const rows = all(sheet(page.tree())[0]!, "li").filter((row) => wordsOf(row).includes(name));
      expect(rows, name).toHaveLength(1);
      // (The name and photo may share a link, or have one each.)
      const links = all(rows[0]!, "a");
      expect([...new Set(links.map((link) => link.attributes.href))], name).toEqual([`/people/${person.id}`]);
      expect(links.map(wordsOf).join(" "), name).toContain(name);
      const photos = links.flatMap((link) => all(link, "img")).map((picture) => picture.attributes.src);
      expect(photos, `${name}'s photo`).toEqual([expect.stringContaining(person.photo!)]);
    }
  });

  it("puts you first as soon as you've given yours", async () => {
    save.mockReturnValue(new Promise(() => {}));
    const page = await open([theos({ count: 2, givers: [SAM] })]);
    await page.record(THEOS);
    await page.number(THEOS);
    expect(wordsOf(sheet(page.tree())[0]!)).toMatch(/You.*Sam/);
  });

  it("has a number to tap that's at least 44px each way", async () => {
    const page = await open([theos({ count: 2, givers: [SAM, RILEY] })]);
    // The button that is the number, or is drawn round it.
    const holdsCount = (one: Node) => "data-golden-count" in one.attributes || all(one, (inside) => "data-golden-count" in inside.attributes).length > 0;
    const button = all(article(page.tree(), THEOS), (one) => one.tag === "button" && holdsCount(one)).at(-1);
    // One small digit is about 8px wide and 16px tall by itself.
    expect(tapArea(button, 16).height).toBeGreaterThanOrEqual(44);
    expect(tapArea(button, 8).width).toBeGreaterThanOrEqual(44);
  });

  it("doesn't change your golden record when the number is tapped", async () => {
    const page = await open([theos({ count: 2, givers: [SAM, RILEY] })]);
    await page.number(THEOS);
    expect(listed(page.tree()).length).toBeGreaterThanOrEqual(2);
    expect(save).not.toHaveBeenCalled();
    expect(page.of(THEOS).button).toBe("not chosen");
  });
});

describe("your own post", () => {
  it("has no button, but a gold record and the number once someone gave one", async () => {
    const page = await open([yours({ count: 2, givers: [SAM, GHOST] })]);
    expect(page.of(YOURS)).toEqual({ button: null, count: "2", border: false });
    const none = await open([yours({ count: 0 })]);
    expect(none.of(YOURS)).toEqual({ button: null, count: null, border: false });
    expect(pictures(article(page.tree(), YOURS))).toBeGreaterThan(0);
  });

  it("shows the record only with at least one", async () => {
    const drawn = async (count: number) => pictures((await open([yours({ count, givers: [] })])).tree());
    expect(await drawn(1)).toBeGreaterThan(await drawn(0));
  });

  it("lists everyone who gave one, “Someone” for a person you can no longer see", async () => {
    const page = await open([yours({ count: 2, givers: [SAM, GHOST] })]);
    await page.number(YOURS);
    const words = wordsOf(sheet(page.tree())[0]!);
    expect(words).toMatch(/Sam.*Someone/);
    expect(words).not.toContain("not connected");
  });
});

describe("a post from an earlier week", () => {
  it("can't be tapped, and keeps its icon, its number and the border on your choice", async () => {
    const page = await open([theos({ count: 2, givers: [YOU, SAM], canChange: false }), mias({ count: 1, givers: [SAM], canChange: false })], {
      pickId: THEOS,
      author: "Theo",
    });
    expect(page.of(THEOS)).toEqual({ button: null, count: "2", border: true });
    expect(page.of(MIAS)).toEqual({ button: null, count: "1", border: false });
  });

  it("shows nothing when it got none", async () => {
    const drawn = async (count: number) => {
      const page = await open([theos({ count, canChange: false })]);
      return { ...page.of(THEOS), pictures: pictures(page.tree()) };
    };
    const [one, none] = [await drawn(1), await drawn(0)];
    expect(one.count).toBe("1");
    expect(none).toMatchObject({ button: null, count: null, border: false });
    expect(one.pictures).toBeGreaterThan(none.pictures);
  });
});
