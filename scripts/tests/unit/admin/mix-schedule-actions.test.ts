// The prompt schedule's server actions (src/features/admin/actions.ts): each
// checks the caller is an admin, then its input, then changes the week through
// the database's own function as the logged-in person.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { confirmMixPrompt, saveMixDraft, unconfirmMixPrompt } from "@/features/admin/actions";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";

// The secret-key client must never be used here: count any use of it.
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

const SAVE = "rpc:admin_save_mix_draft";
const CONFIRM = "rpc:admin_confirm_mix_prompt";
const UNCONFIRM = "rpc:admin_unconfirm_mix_prompt";
const TUESDAY = "2027-01-12";
const WORDS = "A song for a long drive";
const PROBLEM = { error: expect.stringMatching(/\S/) };

const ACTIONS = [
  { name: "saving a draft", key: SAVE, run: () => saveMixDraft(TUESDAY, WORDS), given: { p_opens_on: TUESDAY, p_prompt: WORDS } },
  { name: "confirming", key: CONFIRM, run: () => confirmMixPrompt(TUESDAY, WORDS), given: { p_opens_on: TUESDAY, p_prompt: WORDS } },
  { name: "moving back to draft", key: UNCONFIRM, run: () => unconfirmMixPrompt(TUESDAY), given: { p_opens_on: TUESDAY } },
];

const given = (key: string) => fake().callsFor(key).map((call) => call.args[0]);
const changes = () => [SAVE, CONFIRM, UNCONFIRM].flatMap(given);
const outcome = (running: Promise<unknown>) => running.catch((thrown: unknown) => thrown);

let logged: ReturnType<typeof vi.spyOn>[];
beforeEach(() => {
  secretKey.used = 0;
  logged = (["error", "warn", "info", "log"] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
  fake().answer("rpc:is_admin", { data: true });
});

describe.each(ACTIONS)("$name", ({ key, run, given: expected }) => {
  it("changes the week as the logged-in admin, never with the secret key, and gives back no error", async () => {
    const result = await run();
    expect(given(key)).toEqual([expected]);
    expect(changes()).toHaveLength(1);
    expect(result).toEqual({});
    expect(secretKey.used).toBe(0);
  });

  it("says 'not found' to someone who isn't an admin, changing nothing", async () => {
    fake().answer("rpc:is_admin", { data: false });
    expect(await outcome(run())).toHaveProperty("message", "notFound");
    expect(changes()).toEqual([]);
  });

  it("sends a logged-out visitor to the login page, changing nothing", async () => {
    signOut();
    expect(await outcome(run())).toMatchObject({ url: "/login" });
    expect(changes()).toEqual([]);
  });

  it.each(["55000", "22023", "42501", "XX000"])("gives an error when the database refuses or fails (%s)", async (code) => {
    fake().answer(key, { error: { code, message: "refused" } });
    expect(await run()).toEqual(PROBLEM);
  });

  it("never writes the prompt's words to the logs, even when the database quotes them", async () => {
    const error = { code: "XX000", message: `down while saving ${WORDS}`, details: `Failing row contains (${WORDS}).` };
    fake().answer(key, { error });
    expect(await run()).toEqual(PROBLEM);
    const written = JSON.stringify(
      logged.flatMap((spy) => spy.mock.calls),
      (_key, value) => (value instanceof Error ? { ...value, message: value.message, stack: value.stack, cause: value.cause } : value),
    );
    expect(written).not.toContain(WORDS);
  });
});

describe("the words", () => {
  it("are tidied before they're saved or confirmed", async () => {
    await saveMixDraft(TUESDAY, "  A song for\na long drive ");
    await confirmMixPrompt(TUESDAY, "\nA song for\na long drive  ");
    expect(given(SAVE)).toEqual([{ p_opens_on: TUESDAY, p_prompt: WORDS }]);
    expect(given(CONFIRM)).toEqual([{ p_opens_on: TUESDAY, p_prompt: WORDS }]);
  });

  it("can be 200 characters but not 201, an emoji counting as one", async () => {
    const longest = "😀".repeat(200);
    expect(await saveMixDraft(TUESDAY, longest)).toEqual({});
    expect(await confirmMixPrompt(TUESDAY, longest)).toEqual({});
    expect(await saveMixDraft(TUESDAY, `${longest}a`)).toEqual(PROBLEM);
    expect(await confirmMixPrompt(TUESDAY, `${longest}a`)).toEqual(PROBLEM);
    expect(changes()).toEqual([
      { p_opens_on: TUESDAY, p_prompt: longest },
      { p_opens_on: TUESDAY, p_prompt: longest },
    ]);
  });

  it("clear the week's draft when a blank box is saved", async () => {
    expect(await saveMixDraft(TUESDAY, " \n ")).toEqual({});
    expect(given(SAVE)).toEqual([{ p_opens_on: TUESDAY, p_prompt: "" }]);
  });

  it.each([["empty", ""], ["only spaces", "   "], ["only line breaks", "\n\r\n"]])("can't be confirmed when they're %s", async (_what, words) => {
    expect(await confirmMixPrompt(TUESDAY, words)).toEqual(PROBLEM);
    expect(changes()).toEqual([]);
  });
});

describe("malformed input", () => {
  it.each<[string, unknown]>([["nothing", undefined], ["null", null], ["a number", 7], ["an object", { text: WORDS }]])(
    "refuses %s as a prompt without changing anything",
    async (_what, words) => {
      expect(await saveMixDraft(TUESDAY, words as string)).toEqual(PROBLEM);
      expect(await confirmMixPrompt(TUESDAY, words as string)).toEqual(PROBLEM);
      expect(changes()).toEqual([]);
    },
  );

  it.each<[string, unknown]>([["nothing", undefined], ["null", null], ["empty text", ""], ["words", "next Tuesday"], ["a number", 20270112], ["an object", { opensOn: TUESDAY }]])(
    "refuses %s as a date without changing anything",
    async (_what, date) => {
      expect(await saveMixDraft(date as string, WORDS)).toEqual(PROBLEM);
      expect(await confirmMixPrompt(date as string, WORDS)).toEqual(PROBLEM);
      expect(await unconfirmMixPrompt(date as string)).toEqual(PROBLEM);
      expect(changes()).toEqual([]);
    },
  );

  it("isn't looked at until the caller is known to be an admin", async () => {
    fake().answer("rpc:is_admin", { data: false });
    expect(await outcome(saveMixDraft("next Tuesday", "a".repeat(201)))).toHaveProperty("message", "notFound");
    expect(await outcome(confirmMixPrompt(TUESDAY, ""))).toHaveProperty("message", "notFound");
    expect(await outcome(unconfirmMixPrompt("next Tuesday"))).toHaveProperty("message", "notFound");
  });
});
