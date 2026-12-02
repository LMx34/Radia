// The data layer for profiles: getProfile and updateProfile.
import { describe, expect, it } from "vitest";
import { getProfile, updateProfile } from "@/lib/db/profiles";
import { expectDbError, DB_ERROR, filtersOn, methodsOn, newDb } from "./helpers";

const ID = "3f2b6c1e-8a4d-4f0e-9b7a-2c5d1e9f0a12";
const PROFILE = { id: ID, display_name: "Sam", avatar_url: null, created_at: "2026-11-26T00:00:00.000Z" };

describe("getProfile", () => {
  it("reads one profile by id", async () => {
    const { fake, db } = newDb();
    fake.answer("table:profiles", { data: PROFILE });

    const profile = await getProfile(db, ID);

    expect(profile).toEqual(PROFILE);
    expect(methodsOn(fake, "table:profiles")).toContain("select");
    expect(filtersOn(fake, "table:profiles")).toEqual({ id: ID });
  });

  it("returns null when there's no such profile", async () => {
    const { fake, db } = newDb();
    fake.answer("table:profiles", { data: null });

    const profile = await getProfile(db, ID);

    expect(profile).toBeNull();
    expect(filtersOn(fake, "table:profiles")).toEqual({ id: ID });
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer("table:profiles", { error: DB_ERROR });

    await expectDbError(getProfile(db, ID));
  });
});

describe("updateProfile", () => {
  it("updates the given columns of one profile by id", async () => {
    const { fake, db } = newDb();

    await updateProfile(db, ID, { display_name: "Samantha" });

    expect(fake.argsOf("table:profiles", "update")).toEqual([{ display_name: "Samantha" }]);
    expect(filtersOn(fake, "table:profiles")).toEqual({ id: ID });
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer("table:profiles", { error: DB_ERROR });

    await expectDbError(updateProfile(db, ID, { display_name: "Samantha" }));
  });

  it("throws a DbError with a null code when the error has none", async () => {
    const { fake, db } = newDb();
    const error = { message: "fetch failed" };
    fake.answer("table:profiles", { error });

    await expectDbError(updateProfile(db, ID, { avatar_url: null }), error);
  });
});
