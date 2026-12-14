// Resetting a forgotten password (src/features/auth/actions.ts):
// requestPasswordReset, which asks the database whether the address may
// reset its password and only then has Supabase send the recovery email,
// always answering with the same message; and setNewPassword, which uses the
// link's token_hash, sets the new password and logs out every other device.
// The rule behind both (canResetPassword) and the "sent" message are in
// src/features/auth/rules.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requestPasswordReset, setNewPassword } from "@/features/auth/actions";
import { canResetPassword, PASSWORD_RESET_SENT_MESSAGE } from "@/features/auth/rules";
import { fake, type FakeAnswer } from "../support/fake-supabase";
import { Redirect, setRequestHeaders } from "../support/next";
import { signOut as logOutTestUser } from "../support/user";

const SENT = "If there’s a Radia account with that email, we’ve sent it a link to reset your password. The link works for an hour.";
const INVALID_EMAIL = "Please enter a valid email address.";
const SHORT_PASSWORD = "Your password needs at least 8 characters.";
const INCOMPLETE_LINK = "This reset link isn’t complete. Please ask for a new one.";
const EXPIRED_LINK = "This link has expired or has already been used. Please ask for a new one.";
const GOOGLE_ACCOUNT = "This account logs in with Google. Please use Continue with Google.";
const SAME_PASSWORD = "That’s your current password. Please choose a new one.";
const WEAK_PASSWORD = "Please choose a stronger password.";
const GENERAL = "Something went wrong. Please try again.";

const EMAIL_ACCOUNT = { provider: "email", providers: ["email"] };

// The shared fake client doesn't have these login methods, so they're added
// here for each test. Each records its call on the fake (so callsFor and
// argsOf work as usual) and answers with what the test queued with
// answerAuth(), or { data: null, error: null }. signOut can also be told to
// fail for one scope only (failSignOut).
const authAnswers = new Map<string, FakeAnswer[]>();
let failingSignOutScope: string | null = null;

function answerAuth(key: string, ...results: FakeAnswer[]) {
  authAnswers.set(key, results);
}

function failSignOut(scope: string) {
  failingSignOutScope = scope;
}

function addLoginMethods() {
  const supabase = fake();
  const method = (key: string, name: string) => (...args: unknown[]) => {
    supabase.calls.push({ key, method: name, args });
    if (name === "signOut") {
      const scope = (args[0] as { scope?: string } | undefined)?.scope;
      if (failingSignOutScope && scope === failingSignOutScope) {
        return Promise.resolve({ error: { code: "unexpected_failure", message: "couldn't log out" } });
      }
      return Promise.resolve({ error: null });
    }
    const queue = authAnswers.get(key);
    const found = queue && queue.length > 1 ? queue.shift() : queue?.[0];
    return Promise.resolve({ data: found?.data ?? null, error: found?.error ?? null });
  };
  Object.assign(supabase.client.auth as Record<string, unknown>, {
    resetPasswordForEmail: method("auth:resetPasswordForEmail", "resetPasswordForEmail"),
    verifyOtp: method("auth:verifyOtp", "verifyOtp"),
    updateUser: method("auth:updateUser", "updateUser"),
    signOut: method("auth:signOut", "signOut"),
  });
}

// Everything written to the server's console during a test.
let logged: unknown[][] = [];

beforeEach(() => {
  authAnswers.clear();
  failingSignOutScope = null;
  addLoginMethods();
  setRequestHeaders({ host: "radia-omega.vercel.app", "x-forwarded-proto": "https" });
  logged = [];
  for (const level of ["error", "warn", "log", "info", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logged.push(args);
    });
  }
});

afterEach(() => {
  failingSignOutScope = null;
});

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

function loggedText() {
  return logged.map((args) => args.map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg))).join(" ")).join("\n");
}

// Where a server action sent the browser (its redirect), or null if it
// finished without sending it anywhere, with what it returned.
async function outcome(action: Promise<unknown>): Promise<{ url: string | null; result: unknown }> {
  try {
    return { url: null, result: await action };
  } catch (error) {
    if (error instanceof Redirect) return { url: error.url, result: undefined };
    throw error;
  }
}

const request = (email: string) => requestPasswordReset({}, form({ email }));

describe("canResetPassword", () => {
  it("is true for an account with an email login that isn't linked to Google", () => {
    expect(canResetPassword({ provider: "email", providers: ["email"] })).toBe(true);
    expect(canResetPassword({ providers: ["email"], created_by: "radia-server" })).toBe(true);
  });

  it("is false for an email account marked google_linked", () => {
    expect(canResetPassword({ providers: ["email"] })).toBe(true);
    expect(canResetPassword({ provider: "email", providers: ["email", "google"], google_linked: true })).toBe(false);
    expect(canResetPassword({ provider: "email", providers: ["email"], google_linked: true })).toBe(false);
  });

  it("only counts google_linked when it's exactly true", () => {
    for (const linked of [false, "true", 1, null]) {
      expect(canResetPassword({ providers: ["email"], google_linked: linked }), JSON.stringify(linked)).toBe(true);
    }
  });

  it("is false for a Google-only account, confirmed or not", () => {
    expect(canResetPassword({ providers: ["email"] })).toBe(true);
    expect(canResetPassword({ provider: "google", providers: ["google"] })).toBe(false);
    expect(canResetPassword({ provider: "google", providers: ["google"], name_confirmed: true })).toBe(false);
  });

  it("is false when the providers are missing or aren't a list", () => {
    expect(canResetPassword({ providers: ["email"] })).toBe(true);
    expect(canResetPassword({})).toBe(false);
    expect(canResetPassword({ provider: "email" })).toBe(false);
    expect(canResetPassword({ providers: "email" })).toBe(false);
    expect(canResetPassword(null)).toBe(false);
    expect(canResetPassword(undefined)).toBe(false);
  });
});

describe("PASSWORD_RESET_SENT_MESSAGE", () => {
  it("says a link may have been sent without saying whether the account exists, in British English with curly apostrophes", () => {
    expect(PASSWORD_RESET_SENT_MESSAGE).toBe(SENT);
  });
});

describe("requestPasswordReset", () => {
  it("refuses an empty email, keeping what was typed", async () => {
    expect(await request("")).toEqual({ error: INVALID_EMAIL, values: { email: "" } });
    expect((await request("   "))?.error).toBe(INVALID_EMAIL);
    expect(fake().wasCalled("rpc:password_reset_allowed")).toBe(false);
    expect(fake().wasCalled("auth:resetPasswordForEmail")).toBe(false);
  });

  it("refuses an email without an @, keeping what was typed", async () => {
    expect(await request("sam.example.com")).toEqual({ error: INVALID_EMAIL, values: { email: "sam.example.com" } });
    expect(fake().wasCalled("rpc:password_reset_allowed")).toBe(false);
    expect(fake().wasCalled("auth:resetPasswordForEmail")).toBe(false);
  });

  it("asks the database about the email tidied as log-in does (trimmed, lower case)", async () => {
    fake().answer("rpc:password_reset_allowed", { data: true });
    expect(await request("  Sam@Example.COM \t")).toEqual({ message: SENT });
    expect(fake().argsOf("rpc:password_reset_allowed", "rpc")).toEqual([{ p_email: "sam@example.com" }]);
  });

  it("sends the recovery email, to the tidied address, back to this site's /reset-password, when the database says yes", async () => {
    fake().answer("rpc:password_reset_allowed", { data: true });
    expect(await request(" Sam@Example.com ")).toEqual({ message: SENT });
    expect(fake().callsFor("auth:resetPasswordForEmail")).toHaveLength(1);
    expect(fake().argsOf("auth:resetPasswordForEmail", "resetPasswordForEmail")).toEqual([
      "sam@example.com",
      { redirectTo: "https://radia-omega.vercel.app/reset-password" },
    ]);
  });

  it("sends people back to whichever site they asked from (localhost or a preview)", async () => {
    fake().answer("rpc:password_reset_allowed", { data: true });
    setRequestHeaders({ host: "localhost:3000", "x-forwarded-proto": "http" });
    expect(await request("sam@example.com")).toEqual({ message: SENT });
    setRequestHeaders({ "x-forwarded-host": "radia-git-branch.vercel.app", "x-forwarded-proto": "https", host: "internal" });
    expect(await request("sam@example.com")).toEqual({ message: SENT });
    expect(fake().callsFor("auth:resetPasswordForEmail").map((call) => call.args[1])).toEqual([
      { redirectTo: "http://localhost:3000/reset-password" },
      { redirectTo: "https://radia-git-branch.vercel.app/reset-password" },
    ]);
  });

  it("sends nothing for an address that may not reset its password (no account, or a Google account), with the same message", async () => {
    fake().answer("rpc:password_reset_allowed", { data: false });
    expect(await request("nobody@example.com")).toEqual({ message: SENT });
    expect(fake().wasCalled("rpc:password_reset_allowed")).toBe(true);
    expect(fake().wasCalled("auth:resetPasswordForEmail")).toBe(false);
  });

  it("sends nothing when the database gives no answer, with the same message", async () => {
    fake().answer("rpc:password_reset_allowed", { data: null });
    expect(await request("sam@example.com")).toEqual({ message: SENT });
    expect(fake().wasCalled("auth:resetPasswordForEmail")).toBe(false);
  });

  it("treats the database function failing as not allowed: no email, the same message, logged with its code but never the email", async () => {
    fake().answer("rpc:password_reset_allowed", { error: { code: "PGRST202", message: "function failed" } });
    expect(await request("Sam@Example.com")).toEqual({ message: SENT });
    expect(fake().wasCalled("auth:resetPasswordForEmail")).toBe(false);
    expect(loggedText()).toContain("PGRST202");
    expect(loggedText().toLowerCase()).not.toContain("sam@example.com");
  });

  it("gives the same message when Supabase refuses a second request within a minute", async () => {
    fake().answer("rpc:password_reset_allowed", { data: true });
    answerAuth("auth:resetPasswordForEmail", { error: null }, { error: { code: "over_email_send_rate_limit", message: "For security purposes, you can only request this after 60 seconds." } });
    expect(await request("sam@example.com")).toEqual({ message: SENT });
    expect(await request("sam@example.com")).toEqual({ message: SENT });
    expect(fake().callsFor("auth:resetPasswordForEmail")).toHaveLength(2);
    expect(loggedText().toLowerCase()).not.toContain("sam@example.com");
  });

  it("gives the same message when sending fails in any other way, logging the code but never the email", async () => {
    fake().answer("rpc:password_reset_allowed", { data: true });
    answerAuth("auth:resetPasswordForEmail", { error: { code: "unexpected_failure", message: "Error sending recovery email" } });
    expect(await request("Sam@Example.com")).toEqual({ message: SENT });
    expect(loggedText()).toContain("unexpected_failure");
    expect(loggedText().toLowerCase()).not.toContain("sam@example.com");
  });

  it("answers exactly the same for every outcome, so it can't tell anyone who has an account", async () => {
    const answers: unknown[] = [];
    fake().answer("rpc:password_reset_allowed", { data: true });
    answers.push(await request("sam@example.com"));
    fake().answer("rpc:password_reset_allowed", { data: false });
    answers.push(await request("nobody@example.com"));
    fake().answer("rpc:password_reset_allowed", { error: { code: "XX000", message: "broken" } });
    answers.push(await request("sam@example.com"));
    fake().answer("rpc:password_reset_allowed", { data: true });
    answerAuth("auth:resetPasswordForEmail", { error: { code: "over_email_send_rate_limit", message: "slow down" } });
    answers.push(await request("sam@example.com"));
    expect(answers).toEqual([{ message: SENT }, { message: SENT }, { message: SENT }, { message: SENT }]);
  });

  it("works for a logged-out visitor", async () => {
    logOutTestUser();
    fake().answer("rpc:password_reset_allowed", { data: true });
    expect(await request("sam@example.com")).toEqual({ message: SENT });
    expect(fake().wasCalled("auth:resetPasswordForEmail")).toBe(true);
  });
});

describe("setNewPassword", () => {
  const verified = (appMetadata: Record<string, unknown> = EMAIL_ACCOUNT) => ({
    data: {
      user: { id: "22222222-2222-4222-8222-222222222222", email: "sam@example.com", app_metadata: appMetadata },
      session: { access_token: "token" },
    },
  });
  const save = (values: Record<string, string> = {}) =>
    setNewPassword({}, form({ token_hash: "hash-from-the-link", password: "a new password", ...values }));
  const signOutScopes = () =>
    fake()
      .callsFor("auth:signOut")
      .map((call) => (call.args[0] as { scope?: string } | undefined)?.scope);

  it("refuses a password under 8 characters without using up the link", async () => {
    const { url, result } = await outcome(save({ password: "seven77" }));
    expect(url).toBeNull();
    expect((result as { error?: string } | undefined)?.error).toBe(SHORT_PASSWORD);
    expect(fake().wasCalled("auth:verifyOtp")).toBe(false);
    expect(fake().wasCalled("auth:updateUser")).toBe(false);
  });

  it("says the link is incomplete when there's no token", async () => {
    for (const values of [{ token_hash: "" }, { token_hash: "   " }]) {
      const { url, result } = await outcome(save(values));
      expect(url, JSON.stringify(values)).toBeNull();
      expect((result as { error?: string } | undefined)?.error, JSON.stringify(values)).toBe(INCOMPLETE_LINK);
    }
    const missing = new FormData();
    missing.set("password", "a new password");
    expect((await setNewPassword({}, missing))?.error).toBe(INCOMPLETE_LINK);
    expect(fake().wasCalled("auth:verifyOtp")).toBe(false);
    expect(fake().wasCalled("auth:updateUser")).toBe(false);
  });

  it("checks the link's token_hash as a recovery link", async () => {
    answerAuth("auth:verifyOtp", verified());
    await outcome(save());
    expect(fake().argsOf("auth:verifyOtp", "verifyOtp")).toEqual([{ token_hash: "hash-from-the-link", type: "recovery" }]);
  });

  it("says the link has expired or been used when Supabase won't accept it, without setting a password", async () => {
    answerAuth("auth:verifyOtp", { error: { code: "otp_expired", message: "Email link is invalid or has expired" } });
    const { url, result } = await outcome(save());
    expect(url).toBeNull();
    expect((result as { error?: string } | undefined)?.error).toBe(EXPIRED_LINK);
    expect(fake().wasCalled("auth:updateUser")).toBe(false);
  });

  it("sets the new password, logs out every other device and goes Home", async () => {
    answerAuth("auth:verifyOtp", verified());
    const { url } = await outcome(save({ password: "exactly8" }));
    expect(url).toBe("/");
    expect(fake().argsOf("auth:updateUser", "updateUser")).toEqual([{ password: "exactly8" }]);
    expect(signOutScopes()).toEqual(["others"]);
  });

  it("logs a logged-in visitor in as the link's account, as the link's own login is the one saved", async () => {
    // Someone else is logged in on this device: the reset still runs on the
    // login the link makes, and that login is kept.
    answerAuth("auth:verifyOtp", verified());
    const { url } = await outcome(save());
    expect(url).toBe("/");
    expect(fake().callsFor("auth:verifyOtp")).toHaveLength(1);
    expect(signOutScopes()).not.toContain("local");
  });

  it("refuses an account linked to Google since the email was sent, logging that login out", async () => {
    for (const appMetadata of [
      { provider: "email", providers: ["email", "google"], google_linked: true },
      { provider: "google", providers: ["google"] },
    ]) {
      fake().calls.length = 0;
      answerAuth("auth:verifyOtp", verified(appMetadata));
      const { url, result } = await outcome(save());
      expect(url, JSON.stringify(appMetadata)).toBeNull();
      expect((result as { error?: string } | undefined)?.error, JSON.stringify(appMetadata)).toBe(GOOGLE_ACCOUNT);
      expect(fake().wasCalled("auth:updateUser"), JSON.stringify(appMetadata)).toBe(false);
      expect(signOutScopes(), JSON.stringify(appMetadata)).toEqual(["local"]);
    }
  });

  it("says when the new password is the current one, and logs the link's login out again", async () => {
    answerAuth("auth:verifyOtp", verified());
    answerAuth("auth:updateUser", { error: { code: "same_password", message: "New password should be different from the old password." } });
    const { url, result } = await outcome(save());
    expect(url).toBeNull();
    expect((result as { error?: string } | undefined)?.error).toBe(SAME_PASSWORD);
    expect(signOutScopes()).toEqual(["local"]);
  });

  it("asks for a stronger password when Supabase calls it weak, and logs the link's login out again", async () => {
    answerAuth("auth:verifyOtp", verified());
    answerAuth("auth:updateUser", { error: { code: "weak_password", message: "Password is known to be weak" } });
    const { url, result } = await outcome(save());
    expect(url).toBeNull();
    expect((result as { error?: string } | undefined)?.error).toBe(WEAK_PASSWORD);
    expect(signOutScopes()).toEqual(["local"]);
  });

  it("gives a general message for any other failure, and logs the link's login out again", async () => {
    answerAuth("auth:verifyOtp", verified());
    answerAuth("auth:updateUser", { error: { code: "unexpected_failure", message: "boom" } });
    const { url, result } = await outcome(save());
    expect(url).toBeNull();
    expect((result as { error?: string } | undefined)?.error).toBe(GENERAL);
    expect(signOutScopes()).toEqual(["local"]);
  });

  it("logs this login out too, and says something went wrong, if logging out the other devices fails", async () => {
    answerAuth("auth:verifyOtp", verified());
    failSignOut("others");
    const { url, result } = await outcome(save());
    expect(url).toBeNull();
    expect((result as { error?: string } | undefined)?.error).toBe(GENERAL);
    expect(fake().wasCalled("auth:updateUser")).toBe(true);
    expect(signOutScopes()).toEqual(["others", "local"]);
  });

  it("works for the first save and says the link has expired on the second", async () => {
    answerAuth("auth:verifyOtp", verified(), { error: { code: "otp_expired", message: "Email link is invalid or has expired" } });
    expect((await outcome(save())).url).toBe("/");
    const second = await outcome(save());
    expect(second.url).toBeNull();
    expect((second.result as { error?: string } | undefined)?.error).toBe(EXPIRED_LINK);
    expect(fake().callsFor("auth:updateUser")).toHaveLength(1);
  });

  it("never returns or logs the password, whatever happens", async () => {
    const password = "Secret-Pass-9876";
    const results: unknown[] = [];
    const attempts: (() => void)[] = [
      () => answerAuth("auth:verifyOtp", verified()),
      () => answerAuth("auth:verifyOtp", { error: { code: "otp_expired", message: "expired" } }),
      () => answerAuth("auth:verifyOtp", verified({ providers: ["google"] })),
      () => {
        answerAuth("auth:verifyOtp", verified());
        answerAuth("auth:updateUser", { error: { code: "same_password", message: "same" } });
      },
      () => {
        answerAuth("auth:verifyOtp", verified());
        answerAuth("auth:updateUser", { error: { code: "weak_password", message: "weak" } });
      },
      () => {
        answerAuth("auth:verifyOtp", verified());
        answerAuth("auth:updateUser", { error: { code: "unexpected_failure", message: "boom" } });
      },
      () => {
        answerAuth("auth:verifyOtp", verified());
        failSignOut("others");
      },
    ];
    for (const prepare of attempts) {
      authAnswers.clear();
      failingSignOutScope = null;
      prepare();
      results.push((await outcome(save({ password }))).result);
    }
    results.push((await outcome(save({ password: "short" }))).result);
    results.push((await outcome(save({ token_hash: "", password }))).result);
    expect(results.map((result) => (result as { error?: string } | undefined)?.error)).toEqual([
      undefined, // saved: it went Home
      EXPIRED_LINK,
      GOOGLE_ACCOUNT,
      SAME_PASSWORD,
      WEAK_PASSWORD,
      GENERAL,
      GENERAL,
      SHORT_PASSWORD,
      INCOMPLETE_LINK,
    ]);
    expect(JSON.stringify(results)).not.toContain(password);
    expect(loggedText()).not.toContain(password);
  });
});
