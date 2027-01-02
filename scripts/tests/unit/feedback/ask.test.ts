// When the Feed asks for feedback (src/features/feedback/ask.ts), and saving
// that it has (saveFeedbackAsk).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveFeedbackAsk } from "@/features/feedback/actions";
import { nextFeedbackAsk } from "@/features/feedback/ask";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";

const FIRST = "2027-01-03T03:00:00.000Z"; // Sunday 3 January 2027, 1pm in Brisbane
const SECOND = "2027-01-10T03:00:00.000Z";
const LATER = "2027-02-07T03:00:00.000Z";

type Case = { at?: string; joined?: string | null; asked?: unknown; sent?: boolean };
const ask = ({ at = FIRST, joined = "2026-12-01T00:00:00Z", asked, sent = false }: Case = {}) =>
  nextFeedbackAsk({
    preferences: asked === undefined ? {} : { feedbackAsk: asked },
    latestReveal: Date.parse(at),
    createdAt: async () => joined,
    hasSent: async () => sent,
  });

describe("the first time", () => {
  it("asks from the 3 January reveal, whenever the account first comes", async () => {
    expect(await ask({ at: "2026-12-27T03:00:00.000Z" })).toBeNull();
    expect(await ask()).toBe(FIRST);
    expect(await ask({ at: LATER })).toBe(LATER);
  });

  it("asks someone who has already sent feedback", async () => {
    expect(await ask({ sent: true })).toBe(FIRST);
  });

  it("only asks accounts from before that reveal", async () => {
    expect(await ask({ joined: "2027-01-03T02:59:59Z" })).toBe(FIRST);
    expect(await ask({ joined: FIRST })).toBeNull();
    expect(await ask({ joined: null })).toBeNull();
  });

  it("counts anything unexpected as not asked", async () => {
    for (const asked of [null, 5, "soon", {}]) expect(await ask({ asked })).toBe(FIRST);
  });
});

describe("the second time", () => {
  it("asks after the next reveal, then never again", async () => {
    expect(await ask({ asked: FIRST })).toBeNull();
    expect(await ask({ asked: FIRST, at: SECOND })).toBe("done");
    expect(await ask({ asked: FIRST, at: LATER })).toBe("done");
    expect(await ask({ asked: "done", at: LATER })).toBeNull();
  });

  it("doesn't ask someone who has sent feedback", async () => {
    expect(await ask({ asked: FIRST, at: SECOND, sent: true })).toBeNull();
  });
});

describe("saving it", () => {
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
  const SET = "rpc:set_my_preference";

  it.each([FIRST, "done"])("saves %s as feedbackAsk", async (value) => {
    fake().answer(SET, { data: {} });
    expect(await saveFeedbackAsk(value)).toEqual({ saved: true });
    expect(fake().callsFor(SET)).toHaveLength(1);
    expect(JSON.stringify(fake().callsFor(SET))).toContain(`"key":"feedbackAsk","value":"${value}"`);
  });

  it("refuses anything else, and logged-out visitors", async () => {
    for (const value of ["later", "", null, 3, {}, "2027-99-99T00:00:00Z"]) expect(await saveFeedbackAsk(value)).toEqual({ saved: false });
    signOut();
    expect(await saveFeedbackAsk("done")).toEqual({ saved: false });
    expect(fake().callsFor(SET)).toHaveLength(0);
  });

  it("never throws", async () => {
    fake().answer(SET, { error: { code: "XX000", message: "down" } });
    expect(await saveFeedbackAsk("done")).toEqual({ saved: false });
  });
});
