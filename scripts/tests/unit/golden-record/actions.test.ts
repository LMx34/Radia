// Saving a golden record, and that the introduction has been seen
// (src/features/golden-record/actions.ts).
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as admin from "@/lib/supabase/admin";
import { saveGoldenIntroSeen, setGoldenRecord } from "@/features/golden-record/actions";
import { fake } from "../support/fake-supabase";
import { Redirect } from "../support/next";
import { resetUser, signOut } from "../support/user";

const PICK = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const GIVE = "rpc:give_golden_record";
const TAKE_BACK = "rpc:take_back_golden_record";
const calls = (key: string) => fake().callsFor(key).filter((call) => call.method === "rpc").map((call) => call.args[0]);

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("setting a golden record", () => {
  it("gives it to a pick, and takes it back", async () => {
    expect(await setGoldenRecord(PICK, true)).toEqual({ ok: true });
    expect(calls(GIVE)).toEqual([{ p_pick_id: PICK }]);
    expect(calls(TAKE_BACK)).toEqual([]);

    expect(await setGoldenRecord(PICK, false)).toEqual({ ok: true });
    expect(calls(GIVE)).toHaveLength(1);
    expect(calls(TAKE_BACK)).toEqual([{ p_pick_id: PICK }]);
  });

  it("saves with your own login, never the server's key", async () => {
    const serverKey = vi.spyOn(admin, "createAdminClient");
    await setGoldenRecord(PICK, true);
    expect(calls(GIVE)).toHaveLength(1);
    expect(serverKey).not.toHaveBeenCalled();
  });

  it.each([
    ["a pick you may not give it to", "42501"],
    ["a week that's over", "55000"],
    ["a database that's down", "XX000"],
  ])("says it wasn't saved for %s", async (_, code) => {
    fake().answer(GIVE, { error: { code, message: "refused" } });
    fake().answer(TAKE_BACK, { error: { code, message: "refused" } });
    expect(await setGoldenRecord(PICK, true)).toEqual({ ok: false });
    expect(await setGoldenRecord(PICK, false)).toEqual({ ok: false });
    expect([calls(GIVE).length, calls(TAKE_BACK).length]).toEqual([1, 1]);
  });

  it("refuses something that isn't a pick's ID without asking the database", async () => {
    expect(await setGoldenRecord("not-a-pick", true)).toEqual({ ok: false });
    expect(await setGoldenRecord(undefined as never, true)).toEqual({ ok: false });
    expect(calls(GIVE)).toEqual([]);
    expect(await setGoldenRecord(PICK, true)).toEqual({ ok: true });
  });

  it("saves nothing for someone who's logged out", async () => {
    signOut();
    const answer = await setGoldenRecord(PICK, true).catch((error: unknown) => error);
    expect(answer instanceof Redirect ? answer.url : answer).toSatisfy((one) => one === "/login" || (one as { ok?: boolean }).ok === false);
    expect(calls(GIVE)).toEqual([]);
    resetUser();
    expect(await setGoldenRecord(PICK, true)).toEqual({ ok: true });
  });
});

describe("saving that the introduction has been seen", () => {
  const SAVE = "rpc:set_my_preference";

  it("keeps it on the account", async () => {
    expect(await saveGoldenIntroSeen()).toEqual({ saved: true });
    expect(calls(SAVE)).toEqual([{ key: "goldenRecordIntro", value: "seen" }]);
  });

  it("says when it couldn't be saved", async () => {
    fake().answer(SAVE, { error: { code: "XX000", message: "down" } });
    expect(await saveGoldenIntroSeen()).toEqual({ saved: false });
    expect(calls(SAVE)).toHaveLength(1);
  });

  it("saves nothing for someone who's logged out", async () => {
    signOut();
    expect(await saveGoldenIntroSeen()).toEqual({ saved: false });
    expect(calls(SAVE)).toEqual([]);
    resetUser();
    expect(await saveGoldenIntroSeen()).toEqual({ saved: true });
  });
});
