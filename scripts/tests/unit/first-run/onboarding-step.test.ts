// Which part of onboarding an account sees (onboardingStep in
// src/features/first-run/onboarding.ts), and the date it starts from.
import { describe, expect, it } from "vitest";
import { ONBOARDING_FROM } from "@/config";
import { onboardingStep } from "@/features/first-run/onboarding";

const NEW = "2027-01-05T09:30:00.123456+00:00";
const OLD = "2026-12-20T09:30:00+00:00";

describe("who counts as a new account", () => {
  it("starts at midnight on 1 January 2027, Brisbane time", () => {
    expect(Date.parse(ONBOARDING_FROM)).toBe(Date.parse("2026-12-31T14:00:00Z"));
  });

  it("includes an account made at that moment, however the time is written", () => {
    for (const createdAt of ["2026-12-31T14:00:00+00:00", "2026-12-31T14:00:00.000Z", "2027-01-01T00:00:00+10:00"]) {
      expect(onboardingStep({ createdAt, preferences: {}, hasPick: false }), createdAt).toBe("walkthrough");
    }
  });

  it("leaves out an account made just before, whatever its progress says", () => {
    for (const createdAt of ["2026-12-31T13:59:59.999999+00:00", "2026-12-31T23:59:59+10:00", OLD]) {
      for (const preferences of [{}, { onboarding: "first-song" }, { onboarding: "nonsense" }]) {
        expect(onboardingStep({ createdAt, preferences, hasPick: false }), createdAt).toBe("done");
      }
    }
  });

  it("shows nothing when it isn't known when the account was made", () => {
    expect(onboardingStep({ createdAt: null, preferences: {}, hasPick: false })).toBe("done");
    expect(onboardingStep({ createdAt: null, preferences: { onboarding: "first-song" }, hasPick: false })).toBe("done");
  });
});

describe("where a new account is up to", () => {
  it("starts with the walkthrough, whether or not they have a pick or it could be checked", () => {
    for (const hasPick of [false, true, null]) {
      expect(onboardingStep({ createdAt: NEW, preferences: { theme: "dark" }, hasPick })).toBe("walkthrough");
    }
  });

  it("goes on to the first-song question once the walkthrough is over", () => {
    expect(onboardingStep({ createdAt: NEW, preferences: { onboarding: "first-song" }, hasPick: false })).toBe("first-song");
  });

  it("leaves the question out when they already have a pick", () => {
    expect(onboardingStep({ createdAt: NEW, preferences: { onboarding: "first-song" }, hasPick: true })).toBe("done");
  });

  it("leaves the question out when their pick couldn't be checked", () => {
    expect(onboardingStep({ createdAt: NEW, preferences: { onboarding: "first-song" }, hasPick: null })).toBe("done");
  });

  it("shows nothing once onboarding is done", () => {
    for (const hasPick of [false, true, null]) {
      expect(onboardingStep({ createdAt: NEW, preferences: { onboarding: "done" }, hasPick })).toBe("done");
    }
  });

  it("counts an unknown saved value as not started", () => {
    for (const onboarding of ["nonsense", "DONE", "First-song", " done", "", "walkthrough", true, 1, null, ["done"], { done: true }]) {
      expect(onboardingStep({ createdAt: NEW, preferences: { onboarding }, hasPick: false }), JSON.stringify(onboarding)).toBe("walkthrough");
    }
  });
});
