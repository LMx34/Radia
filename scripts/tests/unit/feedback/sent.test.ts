// hasSentFeedback (src/features/feedback/sent.ts): whether the logged-in
// person has ever sent feedback, and true when that can't be told, so the
// Home and Feed buttons stay hidden.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hasSentFeedback } from "@/features/feedback/sent";
import { fake } from "../support/fake-supabase";

const secretKey = vi.hoisted(() => ({ used: 0 }));
vi.mock("@/lib/supabase/admin", async () => {
  const { fake } = await import("../support/fake-supabase");
  return {
    createAdminClient: () => {
      secretKey.used += 1;
      return fake().client;
    },
  };
});

const SENT = "rpc:has_sent_feedback";

beforeEach(() => {
  secretKey.used = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("hasSentFeedback", () => {
  it("is true for someone who has sent feedback", async () => {
    fake().answer(SENT, { data: true });
    expect(await hasSentFeedback()).toBe(true);
  });

  it("is false for someone who hasn't, asked with their own client", async () => {
    fake().answer(SENT, { data: false });
    expect(await hasSentFeedback()).toBe(false);
    expect(secretKey.used).toBe(0);
  });

  it("is true when it can't be loaded", async () => {
    fake().answer(SENT, { error: { code: "XX000", message: "down" } });
    expect(await hasSentFeedback()).toBe(true);
  });

  it("is true when the database gives no answer", async () => {
    fake().answer(SENT, { data: null });
    expect(await hasSentFeedback()).toBe(true);
  });
});
