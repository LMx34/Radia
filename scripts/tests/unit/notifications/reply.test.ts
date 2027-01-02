// The reply notification (MESSAGES.reply in src/features/notifications/
// server.ts): "Sam replied to your comment: [the start of the reply]", the
// address given (a post, or the Midweek Mix stories at an answer), and a tag
// of its own for each reply so several stack. It goes under the comments
// switch, which is still the fifth and last kind (no switch of its own).
import { describe, expect, it } from "vitest";
import { MESSAGES, NOTIFICATION_KINDS } from "@/features/notifications/server";

const PICK = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const OWNER = "33333333-3333-4333-8333-333333333333";
const REPLY = "12121212-1212-4121-8121-121212121212";
const LATER_REPLY = "34343434-3434-4343-8343-343434343434";

const said = (text: string) => MESSAGES.reply("Sam", text, `/posts/${PICK}`, REPLY);
const saying = (start: string) => ({ body: `Sam replied to your comment: ${start}` });

describe("the reply notification", () => {
  it("says who replied and how their reply starts, and opens the address it's given", () => {
    expect(MESSAGES.reply("Sam", "Haha so true", `/posts/${PICK}`, REPLY)).toEqual({
      title: "Radia",
      body: "Sam replied to your comment: Haha so true",
      url: `/posts/${PICK}`,
      tag: `reply-${REPLY}`,
    });
    // No switch of its own: it goes under "comment", never a kind of its own.
    // (Golden records, which came later, have their own test in golden-record.test.ts.)
    const kinds = NOTIFICATION_KINDS.filter((kind) => String(kind) !== "golden_record");
    expect(kinds).toEqual(["reminder", "reveal", "friend_request", "request_accepted", "group_add", "comment", "mix"]);
  });

  it("can open the Midweek Mix stories at an answer", () => {
    expect(MESSAGES.reply("Alex", "Same!", `/mix?person=${OWNER}`, REPLY)).toEqual({
      title: "Radia",
      body: "Alex replied to your comment: Same!",
      url: `/mix?person=${OWNER}`,
      tag: `reply-${REPLY}`,
    });
  });

  it("has a tag of its own for each reply, so a later one doesn't replace an earlier one", () => {
    expect(MESSAGES.reply("Sam", "One", `/posts/${PICK}`, REPLY)).toMatchObject({ tag: `reply-${REPLY}` });
    expect(MESSAGES.reply("Sam", "Two", `/posts/${PICK}`, LATER_REPLY)).toMatchObject({ tag: `reply-${LATER_REPLY}` });
  });

  it("shows a reply of 40 characters or fewer whole, and cuts a longer one to its first 40 and “…”", () => {
    expect(said("This one takes me right back to summer!!")).toMatchObject(saying("This one takes me right back to summer!!"));
    expect(said("Saw them live last year and it was the best night ever")).toMatchObject(
      saying("Saw them live last year and it was the b…"),
    );
  });

  it("puts the reply on one line, counting an emoji as one character", () => {
    expect(said("  Great\n\n\npoint,\t\tagreed  ")).toMatchObject(saying("Great point, agreed"));
    expect(said("🎸".repeat(41))).toMatchObject(saying(`${"🎸".repeat(40)}…`));
  });
});
