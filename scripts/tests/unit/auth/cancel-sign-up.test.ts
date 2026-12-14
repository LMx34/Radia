// /welcome's "Cancel" (cancelSignUp in src/features/auth/actions.ts): a new
// Google account that hasn't confirmed its name can delete itself, log out
// and go back to the log-in page. Nobody else's account, and no account that
// doesn't need name confirmation, is ever deleted.
import { beforeEach, describe, expect, it } from "vitest";
import { cancelSignUp } from "@/features/auth/actions";
import { fake, type FakeAnswer } from "../support/fake-supabase";
import { Redirect } from "../support/next";
import { signOut, testUser } from "../support/user";

// The shared fake client doesn't have these login methods, so they're added
// here for each test, as in google.test.ts. Each records its call on the
// fake (so callsFor and argsOf work as usual) and answers with what the test
// queued with answerAuth(), or { data: null, error: null }.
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
    getUser: method("auth:getUser", "getUser"),
    getClaims: method("auth:getClaims", "getClaims"),
    signOut: method("auth:signOut", "signOut"),
  });
  Object.assign(auth.admin, {
    deleteUser: method("auth:admin:deleteUser", "deleteUser"),
    getUserById: method("auth:admin:getUserById", "getUserById"),
  });
}

beforeEach(() => {
  authAnswers.clear();
  addLoginMethods();
});

// Where the action sent the browser, or null if it didn't redirect.
async function whereItGoes(action: Promise<unknown>): Promise<string | null> {
  try {
    await action;
    return null;
  } catch (error) {
    if (error instanceof Redirect) return error.url;
    throw error;
  }
}

const unconfirmedGoogle = { provider: "google", providers: ["google"] };
const confirmedGoogle = { provider: "google", providers: ["google"], name_confirmed: true };
const emailAccount = { provider: "email", providers: ["email"], created_by: "radia-server" };
const googleLinkedEmail = { provider: "email", providers: ["email", "google"], google_linked: true };

// The logged-in account has this app_metadata, wherever the action reads it
// from: the login (getUser or getClaims), the admin client, or the profile.
function loggedInWith(appMetadata: Record<string, unknown>) {
  const user = { id: testUser.id, email: testUser.email, app_metadata: appMetadata, user_metadata: {} };
  answerAuth("auth:getUser", { data: { user } });
  answerAuth("auth:getClaims", {
    data: { claims: { sub: testUser.id, email: testUser.email, app_metadata: appMetadata, user_metadata: {} } },
  });
  answerAuth("auth:admin:getUserById", { data: { user } });
  // An unconfirmed Google account is the only one whose profile is unconfirmed.
  const nameConfirmed = appMetadata !== unconfirmedGoogle;
  fake().answer("table:profiles", {
    data: { id: testUser.id, display_name: testUser.displayName, name_confirmed: nameConfirmed },
  });
}

describe("cancelSignUp", () => {
  it("deletes an account that still needs to confirm its name, logs it out and goes to the log-in page", async () => {
    loggedInWith(unconfirmedGoogle);
    expect(await whereItGoes(cancelSignUp())).toBe("/login");
    expect(fake().callsFor("auth:admin:deleteUser").map((call) => call.args[0])).toEqual([testUser.id]);
    expect(fake().callsFor("auth:signOut").map((call) => call.args[0])).toEqual([{ scope: "local" }]);
  });

  it("deletes the account before logging out", async () => {
    loggedInWith(unconfirmedGoogle);
    expect(await whereItGoes(cancelSignUp())).toBe("/login");
    const order = fake().calls.map((call) => call.key);
    expect(order.indexOf("auth:admin:deleteUser")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("auth:admin:deleteUser")).toBeLessThan(order.indexOf("auth:signOut"));
  });

  it("deletes only the caller's own account", async () => {
    loggedInWith(unconfirmedGoogle);
    expect(await whereItGoes(cancelSignUp())).toBe("/login");
    const deleted = fake().callsFor("auth:admin:deleteUser");
    expect(deleted).toHaveLength(1);
    expect(deleted[0].args[0]).toBe(testUser.id);
  });

  it("deletes nothing for an email account, and goes Home", async () => {
    loggedInWith(emailAccount);
    expect(await whereItGoes(cancelSignUp())).toBe("/");
    expect(fake().wasCalled("auth:admin:deleteUser")).toBe(false);
  });

  it("deletes nothing for an email account linked to Google, and goes Home", async () => {
    loggedInWith(googleLinkedEmail);
    expect(await whereItGoes(cancelSignUp())).toBe("/");
    expect(fake().wasCalled("auth:admin:deleteUser")).toBe(false);
  });

  it("deletes nothing for a Google account that has confirmed its name, and goes Home", async () => {
    loggedInWith(confirmedGoogle);
    expect(await whereItGoes(cancelSignUp())).toBe("/");
    expect(fake().wasCalled("auth:admin:deleteUser")).toBe(false);
  });

  it("sends a logged-out visitor to the log-in page, deleting nothing", async () => {
    signOut();
    answerAuth("auth:getUser", { data: { user: null }, error: { message: "Auth session missing!" } });
    answerAuth("auth:getClaims", { data: null, error: { message: "Auth session missing!" } });
    expect(await whereItGoes(cancelSignUp())).toBe("/login");
    expect(fake().wasCalled("auth:admin:deleteUser")).toBe(false);
  });
});
