// Logging in and signing up with Google: starting the login
// (continueWithGoogle), coming back from it (GET /auth/callback), linking
// Google to an existing email account (which removes its password and signs
// out its other logins), and confirming a new Google account's name
// (confirmName).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { confirmName, continueWithGoogle } from "@/features/auth/actions";
import { GET } from "@/app/auth/callback/route";
import { fake, type FakeAnswer } from "../support/fake-supabase";
import { Redirect, setRequestHeaders } from "../support/next";
import { signOut, testUser } from "../support/user";

// The shared fake client doesn't have these login methods, so they're added
// here for each test. Each records its call on the fake (so callsFor and
// argsOf work as usual) and answers with what the test queued with
// answerAuth(), or { data: null, error: null }.
const authAnswers = new Map<string, FakeAnswer[]>();

function answerAuth(key: string, ...results: FakeAnswer[]) {
  authAnswers.set(key, results);
}

function addLoginMethods() {
  const supabase = fake();
  const method = (key: string, name: string) => (...args: unknown[]) => {
    supabase.calls.push({ key, method: name, args });
    const queue = authAnswers.get(key);
    const found = queue && queue.length > 1 ? queue.shift() : queue?.[0];
    return Promise.resolve({ data: found?.data ?? null, error: found?.error ?? null });
  };
  const auth = supabase.client.auth as Record<string, unknown> & { admin: Record<string, unknown> };
  Object.assign(auth, {
    signInWithOAuth: method("auth:signInWithOAuth", "signInWithOAuth"),
    exchangeCodeForSession: method("auth:exchangeCodeForSession", "exchangeCodeForSession"),
    getUser: method("auth:getUser", "getUser"),
    signOut: method("auth:signOut", "signOut"),
    refreshSession: method("auth:refreshSession", "refreshSession"),
  });
  Object.assign(auth.admin, {
    updateUserById: method("auth:admin:updateUserById", "updateUserById"),
  });
}

beforeEach(() => {
  authAnswers.clear();
  addLoginMethods();
});

// Where a server action sent the browser (its redirect), or null if it
// finished without sending it anywhere.
async function whereItGoes(action: Promise<unknown>): Promise<string | null> {
  try {
    await action;
    return null;
  } catch (error) {
    if (error instanceof Redirect) return error.url;
    throw error;
  }
}

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

// What a server action gave back, or where it sent the browser instead.
async function outcomeOf(action: Promise<unknown>): Promise<unknown> {
  try {
    return await action;
  } catch (error) {
    if (error instanceof Redirect) return { redirectedTo: error.url };
    throw error;
  }
}

const GOOGLE_PAGE = "https://test-project.supabase.co/auth/v1/authorize?provider=google&state=abc";

// ---------------------------------------------------------------------------
// Starting the Google login
// ---------------------------------------------------------------------------

describe("continueWithGoogle", () => {
  function onSite() {
    setRequestHeaders({ "x-forwarded-proto": "https", host: "radia.test" });
  }

  // Where Supabase was asked to send people back to.
  function returnAddress() {
    const [options] = (fake().argsOf("auth:signInWithOAuth", "signInWithOAuth") ?? []) as [
      { options?: { redirectTo?: string } }?,
    ];
    return new URL(options?.options?.redirectTo ?? "about:blank");
  }

  it("starts Supabase's Google login and sends the browser to the address Supabase gives", async () => {
    onSite();
    answerAuth("auth:signInWithOAuth", { data: { provider: "google", url: GOOGLE_PAGE } });
    expect(await whereItGoes(continueWithGoogle(form({})))).toBe(GOOGLE_PAGE);
    expect(fake().callsFor("auth:signInWithOAuth")).toHaveLength(1);
    expect(fake().argsOf("auth:signInWithOAuth", "signInWithOAuth")?.[0]).toMatchObject({ provider: "google" });
  });

  it("asks Google to show the account chooser", async () => {
    onSite();
    answerAuth("auth:signInWithOAuth", { data: { provider: "google", url: GOOGLE_PAGE } });
    expect(await whereItGoes(continueWithGoogle(form({})))).toBe(GOOGLE_PAGE);
    expect(fake().argsOf("auth:signInWithOAuth", "signInWithOAuth")?.[0]).toMatchObject({
      options: { queryParams: { prompt: "select_account" } },
    });
  });

  it("asks Supabase to send people back to this site's /auth/callback, with nothing else when the form is empty", async () => {
    onSite();
    answerAuth("auth:signInWithOAuth", { data: { provider: "google", url: GOOGLE_PAGE } });
    expect(await whereItGoes(continueWithGoogle(form({})))).toBe(GOOGLE_PAGE);
    const back = returnAddress();
    expect(back.origin).toBe("https://radia.test");
    expect(back.pathname).toBe("/auth/callback");
    expect(back.search).toBe("");
  });

  it("takes the site's address from the origin header when that's what the request has", async () => {
    setRequestHeaders({ origin: "https://preview.radia.test" });
    answerAuth("auth:signInWithOAuth", { data: { provider: "google", url: GOOGLE_PAGE } });
    expect(await whereItGoes(continueWithGoogle(form({})))).toBe(GOOGLE_PAGE);
    const back = returnAddress();
    expect(back.origin).toBe("https://preview.radia.test");
    expect(back.pathname).toBe("/auth/callback");
  });

  it("carries a sign-up invite code on the way back", async () => {
    onSite();
    answerAuth("auth:signInWithOAuth", { data: { provider: "google", url: GOOGLE_PAGE } });
    expect(await whereItGoes(continueWithGoogle(form({ code: "K7MP3QXR" })))).toBe(GOOGLE_PAGE);
    const back = returnAddress();
    expect(back.pathname).toBe("/auth/callback");
    expect(back.searchParams.get("invite")).toBe("K7MP3QXR");
    expect(back.searchParams.has("next")).toBe(false);
  });

  it("carries a log-in page's invite path on the way back", async () => {
    onSite();
    answerAuth("auth:signInWithOAuth", { data: { provider: "google", url: GOOGLE_PAGE } });
    expect(await whereItGoes(continueWithGoogle(form({ next: "/join/K7MP3QXR" })))).toBe(GOOGLE_PAGE);
    const back = returnAddress();
    expect(back.pathname).toBe("/auth/callback");
    expect(back.searchParams.get("next")).toBe("/join/K7MP3QXR");
    expect(back.searchParams.has("invite")).toBe(false);
  });

  it("drops a code that can't be real and a next that isn't an invite path", async () => {
    onSite();
    answerAuth("auth:signInWithOAuth", { data: { provider: "google", url: GOOGLE_PAGE } });
    const tries: Record<string, string>[] = [
      { code: "nonsense" },
      { next: "//evil.example" },
      { next: "https://evil.example/add/K7MP3QXR" },
      { next: "/settings" },
      { code: "nonsense", next: "/add/../settings" },
    ];
    for (const values of tries) {
      expect(await whereItGoes(continueWithGoogle(form(values))), JSON.stringify(values)).toBe(GOOGLE_PAGE);
    }
    const calls = fake().callsFor("auth:signInWithOAuth");
    expect(calls).toHaveLength(5);
    for (const call of calls) {
      const back = new URL((call.args[0] as { options: { redirectTo: string } }).options.redirectTo);
      expect(back.pathname).toBe("/auth/callback");
      expect(back.searchParams.has("invite"), back.href).toBe(false);
      expect(back.searchParams.has("next"), back.href).toBe(false);
    }
  });

  it("sends people to the log-in page's Google message if Supabase refuses to start", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    onSite();
    answerAuth("auth:signInWithOAuth", { error: { code: "provider_disabled", message: "Unsupported provider" } });
    expect(await whereItGoes(continueWithGoogle(form({})))).toBe("/login?error=google");
  });
});

// ---------------------------------------------------------------------------
// Coming back: GET /auth/callback
// ---------------------------------------------------------------------------

const PERSON_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

type Account = { app_metadata: Record<string, unknown>; user_metadata?: Record<string, unknown> };

const newGoogleAccount: Account = {
  app_metadata: { provider: "google", providers: ["google"] },
  user_metadata: { full_name: "Sam Smith" },
};
const confirmedGoogleAccount: Account = {
  app_metadata: { provider: "google", providers: ["google"], name_confirmed: true },
};
const emailAccountFirstLinked: Account = {
  app_metadata: { provider: "email", providers: ["email", "google"] },
};
const emailAccountAlreadyLinked: Account = {
  app_metadata: { provider: "email", providers: ["email", "google"], google_linked: true },
};

// The code swap succeeds and logs in this account (given by both the swap's
// answer and getUser, whichever the route reads).
function loggedInAs(account: Account) {
  const user = { id: PERSON_ID, email: "sam@example.com", user_metadata: {}, ...account };
  answerAuth("auth:exchangeCodeForSession", {
    data: { user, session: { access_token: "token", refresh_token: "refresh", user } },
  });
  answerAuth("auth:getUser", { data: { user } });
}

// Where the callback sends the browser, as a path with its query.
async function callback(query: string) {
  const response = await GET(new NextRequest(`https://radia.test/auth/callback${query}`));
  // A redirect's address is in its Location header.
  const url = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
  if (!url) return null;
  const parsed = new URL(url, "https://radia.test");
  expect(parsed.origin, "never redirects to another site").toBe("https://radia.test");
  return parsed.pathname + parsed.search;
}

describe("the callback: finishing the login", () => {
  it("swaps the code for a login", async () => {
    loggedInAs(confirmedGoogleAccount);
    expect(await callback("?code=abc123")).toBe("/");
    expect(fake().argsOf("auth:exchangeCodeForSession", "exchangeCodeForSession")).toEqual(["abc123"]);
  });

  it("goes to the log-in page's Google message when the swap fails (such as coming back twice)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answerAuth("auth:exchangeCodeForSession", { error: { code: "flow_state_not_found", message: "invalid flow state" } });
    expect(await callback("?code=used-already")).toBe("/login?error=google");
  });

  it("goes to the log-in page's Google message when there's no code", async () => {
    expect(await callback("")).toBe("/login?error=google");
    expect(fake().wasCalled("auth:exchangeCodeForSession")).toBe(false);
  });

  it("goes to the log-in page's Google message when Google sent back an error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await callback("?error=access_denied&error_description=The+user+cancelled")).toBe("/login?error=google");
    expect(fake().wasCalled("auth:exchangeCodeForSession")).toBe(false);
  });
});

describe("the callback: a new Google account", () => {
  it("goes to /welcome to confirm the name", async () => {
    loggedInAs(newGoogleAccount);
    expect(await callback("?code=abc123")).toBe("/welcome");
  });

  // Unique display names: a new Google account isn't connected to anyone
  // until it confirms its name, so its invite goes along to /welcome.
  it("carries their invite to /welcome without connecting them yet", async () => {
    loggedInAs(newGoogleAccount);
    expect(await callback("?code=abc123&invite=K7MP3QXR")).toBe("/welcome?invite=K7MP3QXR");
    expect(fake().wasCalled("rpc:connect_new_account")).toBe(false);
  });

  it("carries the invite tidied (capitals, no dash)", async () => {
    loggedInAs(newGoogleAccount);
    expect(await callback("?code=abc123&invite=k7mp-3qxr")).toBe("/welcome?invite=K7MP3QXR");
    expect(fake().wasCalled("rpc:connect_new_account")).toBe(false);
  });

  it("doesn't try with an invite that can't be real, and still goes to /welcome", async () => {
    loggedInAs(newGoogleAccount);
    expect(await callback("?code=abc123&invite=nonsense")).toBe("/welcome");
    expect(fake().wasCalled("rpc:connect_new_account")).toBe(false);
  });

  it("never connects a new Google account, with or without an invite", async () => {
    loggedInAs(newGoogleAccount);
    expect(await callback("?code=abc123")).toBe("/welcome");
    expect(await callback("?code=abc123&invite=ABCDEFGH")).toBe("/welcome?invite=ABCDEFGH");
    expect(fake().wasCalled("rpc:connect_new_account")).toBe(false);
  });

  it("goes to /welcome even with an invite path in next", async () => {
    loggedInAs(newGoogleAccount);
    expect(await callback("?code=abc123&next=%2Fadd%2FK7MP3QXR")).toBe("/welcome");
  });

  it("never touches the account's password or other logins", async () => {
    loggedInAs(newGoogleAccount);
    expect(await callback("?code=abc123")).toBe("/welcome");
    expect(fake().wasCalled("auth:admin:updateUserById")).toBe(false);
    expect(fake().callsFor("auth:signOut")).toHaveLength(0);
  });
});

describe("the callback: an email account logging in with Google for the first time", () => {
  it("replaces the password with a long random one and marks the account linked, in one admin call", async () => {
    loggedInAs(emailAccountFirstLinked);
    expect(await callback("?code=abc123")).toBe("/");
    const updates = fake().callsFor("auth:admin:updateUserById");
    expect(updates).toHaveLength(1);
    const [id, changes] = updates[0].args as [string, { password?: unknown; app_metadata?: Record<string, unknown> }];
    expect(id).toBe(PERSON_ID);
    expect(changes.app_metadata).toMatchObject({ google_linked: true });
    expect(typeof changes.password).toBe("string");
    // 32 random bytes are at least 43 characters however they're written out.
    expect((changes.password as string).length).toBeGreaterThanOrEqual(43);
  });

  it("makes a different password each time, from a secure random source", async () => {
    const weak = vi.spyOn(Math, "random");
    loggedInAs(emailAccountFirstLinked);
    expect(await callback("?code=first")).toBe("/");
    expect(await callback("?code=second")).toBe("/");
    const passwords = fake()
      .callsFor("auth:admin:updateUserById")
      .map((call) => (call.args[1] as { password?: unknown }).password);
    expect(passwords).toHaveLength(2);
    expect(typeof passwords[0]).toBe("string");
    expect(passwords[0]).not.toBe(passwords[1]);
    expect(weak).not.toHaveBeenCalled();
  });

  it("signs out every other login of the account", async () => {
    loggedInAs(emailAccountFirstLinked);
    expect(await callback("?code=abc123")).toBe("/");
    const signOuts = fake().callsFor("auth:signOut");
    expect(signOuts.map((call) => call.args[0])).toEqual([{ scope: "others" }]);
  });

  it("goes back to the invite they came from", async () => {
    loggedInAs(emailAccountFirstLinked);
    expect(await callback("?code=abc123&next=%2Fjoin%2FK7MP3QXR")).toBe("/join/K7MP3QXR");
    expect(fake().callsFor("auth:admin:updateUserById")).toHaveLength(1);
  });

  it("if the update fails, logs them out of this device too and shows the Google message, leaving other logins as they were", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    loggedInAs(emailAccountFirstLinked);
    answerAuth("auth:admin:updateUserById", { error: { code: "unexpected_failure", message: "boom" } });
    expect(await callback("?code=abc123&next=%2Fjoin%2FK7MP3QXR")).toBe("/login?error=google");
    const signOuts = fake().callsFor("auth:signOut").map((call) => call.args[0] as { scope?: string } | undefined);
    expect(signOuts.length).toBeGreaterThan(0);
    expect(signOuts.some((options) => options?.scope !== "others")).toBe(true);
  });

  it("doesn't connect anyone through an invite (it isn't a new account)", async () => {
    loggedInAs(emailAccountFirstLinked);
    expect(await callback("?code=abc123&invite=K7MP3QXR")).toBe("/");
    expect(fake().wasCalled("rpc:connect_new_account")).toBe(false);
  });
});

describe("the callback: any other Google login", () => {
  it("goes Home, without touching the account", async () => {
    for (const account of [confirmedGoogleAccount, emailAccountAlreadyLinked]) {
      loggedInAs(account);
      expect(await callback("?code=abc123"), JSON.stringify(account.app_metadata)).toBe("/");
    }
    expect(fake().wasCalled("auth:admin:updateUserById")).toBe(false);
    expect(fake().callsFor("auth:signOut")).toHaveLength(0);
    expect(fake().wasCalled("rpc:connect_new_account")).toBe(false);
  });

  it("goes back to the invite path in next", async () => {
    loggedInAs(confirmedGoogleAccount);
    expect(await callback("?code=abc123&next=%2Fadd%2FK7MP3QXR")).toBe("/add/K7MP3QXR");
    loggedInAs(emailAccountAlreadyLinked);
    expect(await callback("?code=abc123&next=%2Fjoin%2FK7MP3QXR")).toBe("/join/K7MP3QXR");
  });

  it("goes Home instead of anywhere that isn't an invite path", async () => {
    loggedInAs(confirmedGoogleAccount);
    for (const next of ["//evil.example", "https://evil.example/add/K7MP3QXR", "/settings", "/add/../settings", "javascript:alert(1)"]) {
      expect(await callback(`?code=abc123&next=${encodeURIComponent(next)}`), next).toBe("/");
    }
  });
});

// ---------------------------------------------------------------------------
// Confirming your name: confirmName
// ---------------------------------------------------------------------------

describe("confirmName", () => {
  const confirmWith = (displayName: string) => confirmName({}, form({ displayName }));

  beforeEach(() => {
    answerAuth("auth:getUser", {
      data: { user: { id: testUser.id, email: testUser.email, app_metadata: newGoogleAccount.app_metadata, user_metadata: {} } },
    });
  });

  it("needs a name, keeping what was typed", async () => {
    expect(await confirmWith("")).toEqual({ error: "Please enter your name.", values: { displayName: "" } });
    for (const displayName of ["   ", "\n\t"]) {
      expect((await confirmWith(displayName)).error, JSON.stringify(displayName)).toBe("Please enter your name.");
    }
    expect(fake().wasCalled("table:profiles")).toBe(false);
    expect(fake().wasCalled("rpc:confirm_my_name")).toBe(false);
    expect(fake().wasCalled("auth:admin:updateUserById")).toBe(false);
  });

  it("refuses a name over 30 characters, keeping what was typed", async () => {
    expect(await confirmWith("a".repeat(31))).toEqual({
      error: "Please keep your name to 30 characters or fewer.",
      values: { displayName: "a".repeat(31) },
    });
    expect((await confirmWith("🎸".repeat(31))).error).toBe("Please keep your name to 30 characters or fewer.");
    expect(fake().wasCalled("table:profiles")).toBe(false);
    expect(fake().wasCalled("rpc:confirm_my_name")).toBe(false);
    expect(fake().wasCalled("auth:admin:updateUserById")).toBe(false);
  });

  it("allows 30 characters, counting an emoji as one", async () => {
    expect(await whereItGoes(confirmWith("a".repeat(30)))).toBe("/");
    expect(await whereItGoes(confirmWith("🎸".repeat(30)))).toBe("/");
  });

  it("saves the name, with its spaces tidied, through confirm_my_name", async () => {
    expect(await whereItGoes(confirmWith(`  Sam   ${"b".repeat(25)}  `))).toBe("/");
    expect(fake().callsFor("rpc:confirm_my_name").map((call) => call.args)).toEqual([[{ p_name: `Sam ${"b".repeat(25)}` }]]);
  });

  it("marks the name confirmed with the admin client, then refreshes the login, then goes Home", async () => {
    expect(await whereItGoes(confirmWith("Sam Smith"))).toBe("/");
    const updates = fake().callsFor("auth:admin:updateUserById");
    expect(updates).toHaveLength(1);
    const [id, changes] = updates[0].args as [string, { app_metadata?: Record<string, unknown> }];
    expect(id).toBe(testUser.id);
    expect(changes.app_metadata).toMatchObject({ name_confirmed: true });
    const order = fake().calls.map((call) => call.key);
    const refreshedAt = order.indexOf("auth:refreshSession");
    expect(refreshedAt).toBeGreaterThan(order.indexOf("auth:admin:updateUserById"));
  });

  it("saves the name in the database before marking it confirmed in the login", async () => {
    expect(await whereItGoes(confirmWith("Sam Smith"))).toBe("/");
    const order = fake().calls.map((call) => call.key);
    expect(order.indexOf("rpc:confirm_my_name")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("rpc:confirm_my_name")).toBeLessThan(order.indexOf("auth:admin:updateUserById"));
  });

  it("refuses a taken name with the message, keeping it typed and leaving the account unconfirmed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:confirm_my_name", { error: { code: "23505", message: "duplicate key value violates unique constraint" } });
    expect(await outcomeOf(confirmWith("  Sam   Smith "))).toEqual({
      error: "That name’s already taken. Please choose another.",
      values: { displayName: "Sam Smith" },
    });
    expect(fake().callsFor("rpc:confirm_my_name")).toHaveLength(1);
    expect(fake().wasCalled("auth:admin:updateUserById")).toBe(false);
    expect(fake().wasCalled("auth:refreshSession")).toBe(false);
  });

  it("doesn't connect anyone through the invite when the name is taken", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:confirm_my_name", { error: { code: "23505", message: "duplicate key value violates unique constraint" } });
    const result = await outcomeOf(confirmName({}, form({ displayName: "Sam Smith", code: "K7MP3QXR" })));
    expect(result).toMatchObject({ error: "That name’s already taken. Please choose another." });
    expect(fake().callsFor("rpc:confirm_my_name")).toHaveLength(1);
    expect(fake().wasCalled("rpc:connect_new_account")).toBe(false);
  });

  it("keeps the existing message for a database error that isn't a name clash", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:confirm_my_name", { error: { code: "XX000", message: "boom" } });
    expect(await outcomeOf(confirmWith("Sam Smith"))).toEqual({
      error: "We couldn’t save your name. Please try again.",
      values: { displayName: "Sam Smith" },
    });
    expect(fake().callsFor("rpc:confirm_my_name")).toHaveLength(1);
    expect(fake().wasCalled("auth:admin:updateUserById")).toBe(false);
  });

  it("connects them through the invite code the form sends back, tidied, once the name is confirmed", async () => {
    expect(await whereItGoes(confirmName({}, form({ displayName: "Sam Smith", code: "k7mp-3qxr" })))).toBe("/");
    expect(fake().callsFor("rpc:connect_new_account").map((call) => call.args)).toEqual([
      [{ p_user_id: testUser.id, p_code: "K7MP3QXR" }],
    ]);
    const order = fake().calls.map((call) => call.key);
    expect(order.indexOf("rpc:confirm_my_name")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("rpc:connect_new_account")).toBeGreaterThan(order.indexOf("rpc:confirm_my_name"));
  });

  it("drops an invite code that can't be real, or none, and still confirms the name", async () => {
    expect(await whereItGoes(confirmName({}, form({ displayName: "Sam Smith", code: "nonsense" })))).toBe("/");
    expect(await whereItGoes(confirmName({}, form({ displayName: "Sam Smith" })))).toBe("/");
    expect(fake().callsFor("rpc:confirm_my_name")).toHaveLength(2);
    expect(fake().wasCalled("rpc:connect_new_account")).toBe(false);
  });

  it("sends a logged-out visitor to log in, changing nothing", async () => {
    signOut();
    answerAuth("auth:getUser", { data: { user: null }, error: { message: "Auth session missing!" } });
    expect(await whereItGoes(confirmWith("Sam Smith"))).toBe("/login");
    expect(fake().wasCalled("table:profiles")).toBe(false);
    expect(fake().wasCalled("rpc:confirm_my_name")).toBe(false);
    expect(fake().wasCalled("auth:admin:updateUserById")).toBe(false);
  });
});
