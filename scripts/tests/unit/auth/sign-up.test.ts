// Signing up (signUp in src/features/auth/actions.ts): the checks before an
// account is made, what people are told when Supabase says no, connecting
// them through an invite link, and logging them straight in.
import { describe, expect, it, vi } from "vitest";
import { signUp } from "@/features/auth/actions";
import { fake } from "../support/fake-supabase";

const NEW_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

const valid = { displayName: "Sam Smith", email: "sam@example.com", password: "long enough" };
const signUpWith = (changes: Record<string, string> = {}) => signUp({}, form({ ...valid, ...changes }));

function accountCreated() {
  fake().answer("auth:admin:createUser", { data: { user: { id: NEW_ID } } });
}

describe("the checks before an account is made", () => {
  it("needs a name", async () => {
    for (const displayName of ["", "   ", "\n\t"]) {
      expect((await signUpWith({ displayName })).error, JSON.stringify(displayName)).toBe("Please enter your name.");
    }
    expect(fake().wasCalled("auth:admin:createUser")).toBe(false);
  });

  it("allows names up to 30 characters, counting an emoji as one", async () => {
    accountCreated();
    await expect(signUpWith({ displayName: "a".repeat(30) })).rejects.toMatchObject({ url: "/" });
    await expect(signUpWith({ displayName: "🎸".repeat(30) })).rejects.toMatchObject({ url: "/" });
    expect((await signUpWith({ displayName: "a".repeat(31) })).error).toBe("Please keep your name to 30 characters or fewer.");
  });

  it("tidies the name's spaces before checking and saving it", async () => {
    accountCreated();
    await expect(signUpWith({ displayName: `  Sam   ${"b".repeat(25)}  ` })).rejects.toMatchObject({ url: "/" });
    const [details] = fake().argsOf("auth:admin:createUser", "createUser") as [{ user_metadata: { display_name: string } }];
    expect(details.user_metadata.display_name).toBe(`Sam ${"b".repeat(25)}`);
  });

  it("needs something like an email address", async () => {
    expect((await signUpWith({ email: "not an email" })).error).toBe("Please enter a valid email address.");
  });

  it("needs a password of at least 8 characters", async () => {
    expect((await signUpWith({ password: "1234567" })).error).toBe("Your password needs at least 8 characters.");
    accountCreated();
    await expect(signUpWith({ password: "12345678" })).rejects.toMatchObject({ url: "/" });
  });

  it("keeps what was typed for the form, but never the password", async () => {
    const result = await signUpWith({ password: "short" });
    expect(result.values).toEqual({ displayName: "Sam Smith", email: "sam@example.com" });
    expect(JSON.stringify(result)).not.toContain("short");
  });
});

describe("making the account", () => {
  it("creates it already confirmed, with the email in lower case, the name given and the server's mark", async () => {
    accountCreated();
    await expect(signUpWith({ email: "  Sam@Example.COM " })).rejects.toMatchObject({ url: "/" });
    expect(fake().argsOf("auth:admin:createUser", "createUser")).toEqual([
      {
        email: "sam@example.com",
        password: "long enough",
        email_confirm: true,
        user_metadata: { display_name: "Sam Smith" },
        app_metadata: { created_by: "radia-server" },
      },
    ]);
  });

  it("explains Supabase's refusals", async () => {
    const cases: [string, string][] = [
      ["email_exists", "There’s already an account with that email. Try logging in instead."],
      ["weak_password", "Please choose a stronger password."],
      ["email_address_invalid", "Please enter a valid email address."],
    ];
    for (const [code, message] of cases) {
      fake().answer("auth:admin:createUser", { error: { code, message: code } });
      expect((await signUpWith()).error, code).toBe(message);
    }
  });

  it("gives a general message for anything else", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("auth:admin:createUser", { error: { code: "unexpected_failure", message: "boom" } });
    expect((await signUpWith()).error).toBe("Something went wrong creating your account. Please try again.");
    fake().answer("auth:admin:createUser", { data: { user: null } });
    expect((await signUpWith()).error).toBe("Something went wrong creating your account. Please try again.");
  });

  it("logs the new person in and goes Home", async () => {
    accountCreated();
    await expect(signUpWith()).rejects.toMatchObject({ url: "/" });
    expect(fake().argsOf("auth:signInWithPassword", "signInWithPassword")).toEqual([
      { email: "sam@example.com", password: "long enough" },
    ]);
  });

  it("sends them to log in if logging in straight away fails (the account still exists)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    accountCreated();
    fake().answer("auth:signInWithPassword", { error: { message: "down" } });
    await expect(signUpWith()).rejects.toMatchObject({ url: "/login" });
  });
});

describe("signing up through an invite link", () => {
  it("connects them using the link's code, tidied", async () => {
    accountCreated();
    await expect(signUpWith({ code: "k7mp-3qxr" })).rejects.toMatchObject({ url: "/" });
    expect(fake().argsOf("rpc:connect_new_account", "rpc")).toEqual([{ p_user_id: NEW_ID, p_code: "K7MP3QXR" }]);
  });

  it("doesn't try with a code that can't be real, or none", async () => {
    accountCreated();
    await expect(signUpWith({ code: "nonsense" })).rejects.toMatchObject({ url: "/" });
    await expect(signUpWith()).rejects.toMatchObject({ url: "/" });
    expect(fake().wasCalled("rpc:connect_new_account")).toBe(false);
  });

  it("still signs them up and logs them in if connecting fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    accountCreated();
    fake().answer("rpc:connect_new_account", { error: { code: "XX000", message: "boom" } });
    await expect(signUpWith({ code: "K7MP3QXR" })).rejects.toMatchObject({ url: "/" });
    expect(fake().wasCalled("auth:signInWithPassword")).toBe(true);
  });

  it("never connects before the checks have passed", async () => {
    await signUpWith({ code: "K7MP3QXR", password: "short" });
    expect(fake().wasCalled("rpc:connect_new_account")).toBe(false);
  });
});
