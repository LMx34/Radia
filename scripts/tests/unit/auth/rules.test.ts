// Google login rules (src/features/auth/rules.ts): which accounts still need
// to confirm their name (needsNameConfirmation), and the name a new Google
// account starts with (googleName).
import { describe, expect, it } from "vitest";
import { googleName, NAME_TAKEN_MESSAGE, needsNameConfirmation } from "@/features/auth/rules";

describe("needsNameConfirmation", () => {
  it("is true for a Google-only account whose name isn't confirmed yet", () => {
    expect(needsNameConfirmation({ provider: "google", providers: ["google"] })).toBe(true);
    expect(needsNameConfirmation({ provider: "google", providers: ["google"], name_confirmed: false })).toBe(true);
  });

  it("is false once the name is confirmed", () => {
    expect(needsNameConfirmation({ provider: "google", providers: ["google"] })).toBe(true);
    expect(needsNameConfirmation({ provider: "google", providers: ["google"], name_confirmed: true })).toBe(false);
  });

  it("only counts name_confirmed when it's exactly true", () => {
    for (const confirmed of ["true", 1, "yes", null]) {
      expect(
        needsNameConfirmation({ providers: ["google"], name_confirmed: confirmed }),
        JSON.stringify(confirmed),
      ).toBe(true);
    }
  });

  it("is false for any account whose providers include email, linked to Google or not", () => {
    expect(needsNameConfirmation({ providers: ["google"] })).toBe(true);
    expect(needsNameConfirmation({ provider: "email", providers: ["email"] })).toBe(false);
    expect(needsNameConfirmation({ provider: "email", providers: ["email", "google"] })).toBe(false);
    expect(needsNameConfirmation({ provider: "email", providers: ["email", "google"], google_linked: true })).toBe(false);
    expect(needsNameConfirmation({ provider: "google", providers: ["google", "email"], name_confirmed: false })).toBe(false);
  });

  it("treats missing providers as not including email", () => {
    expect(needsNameConfirmation({})).toBe(true);
    expect(needsNameConfirmation({ provider: "google" })).toBe(true);
    expect(needsNameConfirmation(null)).toBe(true);
    expect(needsNameConfirmation(undefined)).toBe(true);
    expect(needsNameConfirmation({ name_confirmed: true })).toBe(false);
  });
});

describe("googleName", () => {
  it("uses Google's full name first", () => {
    expect(googleName({ full_name: "Sam Smith", name: "Sammy" })).toBe("Sam Smith");
  });

  it("uses Google's name when there's no full name", () => {
    expect(googleName({ name: "Sammy" })).toBe("Sammy");
    expect(googleName({ email: "sam@example.com", name: "Sammy" })).toBe("Sammy");
  });

  it("collapses and trims the spaces", () => {
    expect(googleName({ full_name: "  Sam   Smith \t " })).toBe("Sam Smith");
    expect(googleName({ name: "\n Sammy  Jo  " })).toBe("Sammy Jo");
  });

  it("cuts a long name to 30 characters, counting an emoji as one", () => {
    expect(googleName({ full_name: "a".repeat(35) })).toBe("a".repeat(30));
    expect(googleName({ full_name: "🎸".repeat(31) })).toBe("🎸".repeat(30));
    expect(googleName({ full_name: "a".repeat(30) })).toBe("a".repeat(30));
  });

  it("gives an empty name when Google gave none", () => {
    expect(googleName({ full_name: "Sam" })).toBe("Sam");
    expect(googleName({})).toBe("");
    expect(googleName(null)).toBe("");
    expect(googleName(undefined)).toBe("");
    expect(googleName({ full_name: "   " })).toBe("");
  });
});

describe("NAME_TAKEN_MESSAGE", () => {
  it("tells people the name is someone else's, in British English with a curly apostrophe", () => {
    expect(NAME_TAKEN_MESSAGE).toBe("That name’s already taken. Please choose another.");
  });
});
