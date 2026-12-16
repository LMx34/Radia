// Connecting Spotify during sign-up: with the feature on (spotifyOAuthSettings()
// isn't null), a new email account (signUp) and a new Google account confirming
// its name on /welcome (confirmName) go to /connect-spotify instead of Home.
// With it off, both go Home as before.
import { beforeEach, describe, expect, it } from "vitest";
import { confirmName, signUp } from "@/features/auth/actions";
import { fake, type FakeAnswer } from "../support/fake-supabase";
import { Redirect } from "../support/next";
import { testUser } from "../support/user";
import { OFF_SETTINGS, switchOff, switchOn } from "../spotify/kit";

const NEW_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

// Where a server action sent the browser, or null if it didn't.
async function whereItGoes(action: Promise<unknown>): Promise<string | null> {
  try {
    await action;
    return null;
  } catch (error) {
    if (error instanceof Redirect) return error.url;
    throw error;
  }
}

describe("signUp", () => {
  const valid = { displayName: "Sam Smith", email: "sam@example.com", password: "long enough" };
  const signUpNow = () => signUp({}, form(valid));

  beforeEach(() => {
    fake().answer("auth:admin:createUser", { data: { user: { id: NEW_ID } } });
  });

  it("goes to /connect-spotify with the feature on, and Home with it off", async () => {
    switchOn();
    expect(await whereItGoes(signUpNow())).toBe("/connect-spotify");
    switchOff();
    expect(await whereItGoes(signUpNow())).toBe("/");
  });

  it("goes Home when any Spotify setting is missing or the switch isn't \"true\"", async () => {
    switchOn();
    expect(await whereItGoes(signUpNow())).toBe("/connect-spotify");
    for (const [label, changes] of OFF_SETTINGS) {
      switchOn(changes);
      expect(await whereItGoes(signUpNow()), label).toBe("/");
    }
  });

  it("still logs the new person in first", async () => {
    switchOn();
    expect(await whereItGoes(signUpNow())).toBe("/connect-spotify");
    expect(fake().argsOf("auth:signInWithPassword", "signInWithPassword")).toEqual([
      { email: "sam@example.com", password: "long enough" },
    ]);
  });
});

describe("confirmName", () => {
  // The shared fake client doesn't have these login methods, so they're
  // added here, recording their calls on the fake.
  const authAnswers = new Map<string, FakeAnswer[]>();

  beforeEach(() => {
    authAnswers.clear();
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
      refreshSession: method("auth:refreshSession", "refreshSession"),
    });
    Object.assign(auth.admin, { updateUserById: method("auth:admin:updateUserById", "updateUserById") });
    authAnswers.set("auth:getUser", [
      {
        data: {
          user: {
            id: testUser.id,
            email: testUser.email,
            app_metadata: { provider: "google", providers: ["google"] },
            user_metadata: {},
          },
        },
      },
    ]);
  });

  const confirmNow = () => confirmName({}, form({ displayName: "Sam Smith" }));

  it("goes to /connect-spotify with the feature on, and Home with it off", async () => {
    switchOn();
    expect(await whereItGoes(confirmNow())).toBe("/connect-spotify");
    switchOff();
    expect(await whereItGoes(confirmNow())).toBe("/");
  });

  it("goes Home when any Spotify setting is missing or the switch isn't \"true\"", async () => {
    switchOn();
    expect(await whereItGoes(confirmNow())).toBe("/connect-spotify");
    for (const [label, changes] of OFF_SETTINGS) {
      switchOn(changes);
      expect(await whereItGoes(confirmNow()), label).toBe("/");
    }
  });

  it("still saves the name and refreshes the login before going on", async () => {
    switchOn();
    expect(await whereItGoes(confirmNow())).toBe("/connect-spotify");
    expect(fake().callsFor("rpc:confirm_my_name").map((call) => call.args)).toEqual([[{ p_name: "Sam Smith" }]]);
    expect(fake().wasCalled("auth:refreshSession")).toBe(true);
  });
});
