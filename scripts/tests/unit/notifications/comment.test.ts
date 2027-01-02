// Comment notifications (src/features/notifications/): what the message says
// (the commenter's name and the start of their comment, with characters
// counted as people see them), the post it opens, its own tag so several
// stack, and its own switch, in Settings and when sending.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { setNotificationSwitch } from "@/features/notifications/actions";
import { MESSAGES, NOTIFICATION_KINDS } from "@/features/notifications/server";
import { NotificationSettings, type NotificationSwitches } from "@/features/notifications/settings";
import { fake } from "../support/fake-supabase";
import { device, fakePushServices, keysRow, loadNotifications } from "./helpers";

const PICK = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const COMMENT = "12121212-1212-4121-8121-121212121212";
const LATER_COMMENT = "34343434-3434-4343-8343-343434343434";
const ANN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BEN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

// What the notification says for Sam's comment `text`.
const said = (text: string) => MESSAGES.comment("Sam", text, PICK, COMMENT);
// What it should say, given the start of the comment it should show.
const saying = (start: string) => ({ body: `Sam commented on your song: ${start}` });

describe("the comment notification", () => {
  it("says who commented and how their comment starts, and opens the post's page", () => {
    expect(MESSAGES.comment("Sam", "Great tune, been on repeat all week", PICK, COMMENT)).toEqual({
      title: "Radia",
      body: "Sam commented on your song: Great tune, been on repeat all week",
      url: `/posts/${PICK}`,
      tag: `comment-${COMMENT}`,
    });
  });

  it("has a tag of its own for each comment, so a later one doesn't replace an earlier one", () => {
    const first = MESSAGES.comment("Sam", "Love this", PICK, COMMENT);
    const second = MESSAGES.comment("Sam", "Love this", PICK, LATER_COMMENT);
    expect(first).toMatchObject({ tag: `comment-${COMMENT}` });
    expect(second).toMatchObject({ tag: `comment-${LATER_COMMENT}` });
  });

  it("shows a comment of 40 characters or fewer whole, with nothing added", () => {
    expect(said("Love this")).toMatchObject(saying("Love this"));
    expect(said("This one takes me right back to summer!!")).toMatchObject(saying("This one takes me right back to summer!!"));
  });

  it("cuts a comment of 41 characters or more to its first 40, followed by “…”", () => {
    expect(said("This one takes me right back to summer!!!")).toMatchObject(saying("This one takes me right back to summer!!…"));
    expect(said("Saw them live last year and it was the best night ever")).toMatchObject(
      saying("Saw them live last year and it was the b…"),
    );
  });

  it("drops a space the first 40 characters end with, before the “…”", () => {
    expect(said("Been on repeat since Sunday, what a bop and a half")).toMatchObject(
      saying("Been on repeat since Sunday, what a bop…"),
    );
  });

  it("turns every run of spaces, tabs and line breaks into one space, and drops them at either end", () => {
    expect(said("  Great\n\n\n\ntune,\t\tbeen   on repeat\r\n\r\nall week \n ")).toMatchObject(
      saying("Great tune, been on repeat all week"),
    );
  });

  it("counts the characters once the spaces are tidied", () => {
    // 40 characters once tidied, though more as written.
    expect(said("This one takes me\n\n\nright back\n\nto summer!!")).toMatchObject(
      saying("This one takes me right back to summer!!"),
    );
    expect(said("Saw them\n\nlive last year\n\nand it was the best night ever")).toMatchObject(
      saying("Saw them live last year and it was the b…"),
    );
    expect(said("Been on repeat since Sunday, what a bop\n\n\nand a half")).toMatchObject(
      saying("Been on repeat since Sunday, what a bop…"),
    );
  });

  it("counts an emoji as one character, and never cuts one in half", () => {
    const words = "This one takes me back to every summer!"; // 39 characters
    expect(said("🎸".repeat(40))).toMatchObject(saying("🎸".repeat(40)));
    expect(said("🎸".repeat(41))).toMatchObject(saying(`${"🎸".repeat(40)}…`));
    // A joined emoji (woman singer, with a skin tone) is one character.
    expect(said(`${words}👩🏽‍🎤`)).toMatchObject(saying(`${words}👩🏽‍🎤`));
    expect(said(`${words}👩🏽‍🎤🔥`)).toMatchObject(saying(`${words}👩🏽‍🎤…`));
    expect(said("👩🏽‍🎤".repeat(41))).toMatchObject(saying(`${"👩🏽‍🎤".repeat(40)}…`));
    // So is a flag, and a thumbs up with a skin tone.
    expect(said(`${words}🇦🇺🇦🇺`)).toMatchObject(saying(`${words}🇦🇺…`));
    expect(said(`${words}👍🏾👍🏾`)).toMatchObject(saying(`${words}👍🏾…`));
  });

  it("counts an accented letter as one character, however it's written, and never cuts one in half", () => {
    const words = "This one takes me back to every summer!"; // 39 characters
    const composed = "é"; // one character in the text
    const combining = "é"; // an e and its accent, shown as one letter
    expect(said(composed.repeat(40))).toMatchObject(saying(composed.repeat(40)));
    expect(said(composed.repeat(41))).toMatchObject(saying(`${composed.repeat(40)}…`));
    expect(said(combining.repeat(40))).toMatchObject(saying(combining.repeat(40)));
    expect(said(combining.repeat(41))).toMatchObject(saying(`${combining.repeat(40)}…`));
    expect(said(`${words}${combining}s`)).toMatchObject(saying(`${words}${combining}…`));
  });
});

describe("the comment switch", () => {
  it("comments are a kind of notification of their own, after the other four", () => {
    // (Golden records, which came later, have their own test in golden-record.test.ts.)
    const kinds = NOTIFICATION_KINDS.filter((kind) => String(kind) !== "golden_record");
    expect(kinds).toEqual(["reminder", "reveal", "friend_request", "request_accepted", "group_add", "comment", "mix"]);
  });

  it("turning it off leaves you out of comment notifications, asking about that switch only", async () => {
    const { server, fake: db } = await loadNotifications();
    expect(server.NOTIFICATION_KINDS).toContain("comment");
    const push = fakePushServices();
    db.answer("rpc:notification_keys", { data: [keysRow] });
    db.answer("table:push_subscriptions", { data: [device("ann", ANN), device("ben", BEN)] });
    db.answer("table:notification_settings", { data: [{ user_id: BEN }] }); // Ben has turned comments off
    const message = server.MESSAGES.comment("Sam", "Love this", PICK, COMMENT);
    expect(await server.sendNotifications([ANN, BEN], "comment", message)).toBe(1);
    expect(push.reached()).toEqual(["ann"]);
    const asked = db.callsFor("table:notification_settings").filter((call) => call.method === "eq");
    expect(asked.map((call) => call.args)).toEqual([["comment", false]]);
  });

  it("Settings can switch comment notifications off and on again", async () => {
    expect(await setNotificationSwitch("comment", false)).toEqual({ ok: true });
    expect(await setNotificationSwitch("comment", true)).toEqual({ ok: true });
    expect(fake().callsFor("rpc:set_notification_setting").map((call) => call.args)).toEqual([
      [{ p_kind: "comment", p_on: false }],
      [{ p_kind: "comment", p_on: true }],
    ]);
  });
});

describe("Settings", () => {
  const all = (on: boolean) => Object.fromEntries(NOTIFICATION_KINDS.map((kind) => [kind, on])) as NotificationSwitches;
  const allOn = all(true);

  // Every switch in Settings' notifications section, in order: what a screen
  // reader calls it, its hint, and whether it's on.
  function shownSwitches(switches: NotificationSwitches) {
    const markup = renderToStaticMarkup(
      createElement(NotificationSettings, {
        publicKey: "public-key",
        switches,
        times: { lastCall: "Saturday 1pm", reminder: "Sunday 10am", reveal: "Sunday 1pm" },
      }),
    );
    const textOf = new Map<string, string>();
    for (const [, id, text] of markup.matchAll(/<[a-z]+\s[^>]*?\bid="([^"]*)"[^>]*>([^<]*)</g)) textOf.set(id, decode(text));
    return [...markup.matchAll(/<button\s([^>]*)>/g)]
      .map(([, attributes]) => Object.fromEntries([...attributes.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [key, value])))
      .filter((attributes) => attributes.role === "switch")
      .map((attributes) => ({
        name: attributes["aria-label"] ?? textOf.get(attributes["aria-labelledby"] ?? ""),
        hint: textOf.get(attributes["aria-describedby"] ?? ""),
        on: attributes["aria-checked"] === "true",
      }));
  }

  const decode = (text: string) =>
    text.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

  it("has a switch, “Comments on your song”, with its hint, after the ones about friends and groups", () => {
    const shown = shownSwitches(allOn);
    expect(shown).toHaveLength(8);
    expect(shown[5]).toEqual({ name: "Comments on your song", hint: "When someone comments on your song", on: true });
  });

  it("shows it on or off as saved, whatever the others are", () => {
    const off = shownSwitches({ ...allOn, comment: false });
    expect(off.map((shown) => [shown.name, shown.on])).toEqual([
      [expect.any(String), true],
      [expect.any(String), true],
      [expect.any(String), true],
      [expect.any(String), true],
      [expect.any(String), true],
      ["Comments on your song", false],
      [expect.any(String), true],
      [expect.any(String), true],
    ]);
    const onAlone = shownSwitches({ ...all(false), comment: true });
    expect(onAlone.map((shown) => [shown.name, shown.on])).toEqual([
      [expect.any(String), false],
      [expect.any(String), false],
      [expect.any(String), false],
      [expect.any(String), false],
      [expect.any(String), false],
      ["Comments on your song", true],
      [expect.any(String), false],
      [expect.any(String), false],
    ]);
  });
});
