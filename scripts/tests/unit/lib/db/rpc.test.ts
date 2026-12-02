// callRpc: calling a database function by name with typed arguments.
import { describe, expect, it } from "vitest";
import { callRpc } from "@/lib/db/rpc";
import { expectDbError, DB_ERROR, newDb } from "./helpers";

const REVEAL_ISO = "2026-12-06T03:00:00.000Z";
const USER = "3f2b6c1e-8a4d-4f0e-9b7a-2c5d1e9f0a12";

describe("callRpc", () => {
  it("calls the named function with its arguments and returns its data", async () => {
    const { fake, db } = newDb();
    const lockIns = [{ user_id: USER, locked_in: true }];
    fake.answer("rpc:friend_lock_ins", { data: lockIns });

    const result = await callRpc(db, "friend_lock_ins", { reveal: REVEAL_ISO });

    expect(result).toEqual(lockIns);
    expect(fake.callsFor("rpc:friend_lock_ins").map((call) => call.args)).toEqual([[{ reveal: REVEAL_ISO }]]);
  });

  it("returns a function's single value", async () => {
    const { fake, db } = newDb();
    fake.answer("rpc:create_group", { data: "aaaaaaaa-1111-4000-8000-000000000001" });

    expect(await callRpc(db, "create_group", { p_name: "Housemates" })).toBe("aaaaaaaa-1111-4000-8000-000000000001");
    expect(fake.argsOf("rpc:create_group", "rpc")).toEqual([{ p_name: "Housemates" }]);
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer("rpc:leave_group", { error: DB_ERROR });

    await expectDbError(callRpc(db, "leave_group", { p_group_id: "aaaaaaaa-1111-4000-8000-000000000001" }));
  });

  it("throws a DbError with a null code when the error has none", async () => {
    const { fake, db } = newDb();
    const error = { message: "fetch failed" };
    fake.answer("rpc:create_group", { error });

    await expectDbError(callRpc(db, "create_group", { p_name: "Housemates" }), error);
  });
});
