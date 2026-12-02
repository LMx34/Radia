// Logging in and out (logIn and logOut in src/features/auth/actions.ts):
// the messages, and going back to an invite link afterwards without ever
// being sent to another site.
import { describe, expect, it, vi } from "vitest";
import { logIn, logOut } from "@/features/auth/actions";
import { fake } from "../support/fake-supabase";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

const logInWith = (changes: Record<string, string> = {}) =>
  logIn({}, form({ email: "sam@example.com", password: "long enough", ...changes }));

describe("logIn", () => {
  it("needs an email and a password", async () => {
    expect((await logInWith({ email: " " })).error).toBe("Please enter your email and password.");
    expect((await logInWith({ password: "" })).error).toBe("Please enter your email and password.");
    expect(fake().wasCalled("auth:signInWithPassword")).toBe(false);
  });

  it("logs in with the email in lower case, then goes Home", async () => {
    await expect(logInWith({ email: " Sam@Example.com " })).rejects.toMatchObject({ url: "/" });
    expect(fake().argsOf("auth:signInWithPassword", "signInWithPassword")).toEqual([
      { email: "sam@example.com", password: "long enough" },
    ]);
  });

  it("says when the email and password don't match, keeping the email but not the password", async () => {
    fake().answer("auth:signInWithPassword", { error: { code: "invalid_credentials", message: "Invalid login credentials" } });
    const result = await logInWith();
    expect(result).toEqual({
      error: "That email and password don’t match. Please try again.",
      values: { email: "sam@example.com" },
    });
  });

  it("gives a general message for anything else", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("auth:signInWithPassword", { error: { code: "over_request_rate_limit", message: "slow down" } });
    expect((await logInWith()).error).toBe("Something went wrong. Please try again.");
  });

  it("goes back to the invite link they came from", async () => {
    await expect(logInWith({ next: "/join/K7MP3QXR" })).rejects.toMatchObject({ url: "/join/K7MP3QXR" });
    await expect(logInWith({ next: "/add/K7MP3QXR" })).rejects.toMatchObject({ url: "/add/K7MP3QXR" });
  });

  it("goes Home instead of anywhere that isn't an invite link", async () => {
    for (const next of ["//evil.example", "https://evil.example", "/settings", "/add/../settings", "javascript:alert(1)"]) {
      await expect(logInWith({ next }), next).rejects.toMatchObject({ url: "/" });
    }
  });
});

describe("logOut", () => {
  it("logs out this device only, then shows the log-in page", async () => {
    await expect(logOut()).rejects.toMatchObject({ url: "/login" });
    expect(fake().argsOf("auth:signOut", "signOut")).toEqual([{ scope: "local" }]);
  });
});
