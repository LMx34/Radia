// DbError: what the data layer throws when the database returns an error.
import { describe, expect, it } from "vitest";
import { DbError } from "@/lib/db/errors";

describe("DbError", () => {
  it("keeps the database's code and message, and says what was being done", () => {
    const error = new DbError("Loading a pick failed", { code: "42501", message: "permission denied for table picks" });

    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe("42501");
    expect(error.message).toContain("Loading a pick failed");
    expect(error.message).toContain("permission denied for table picks");
  });

  it("has a null code when the database's error has none", () => {
    const error = new DbError("Saving a comment failed", { message: "fetch failed" });

    expect(error.code).toBeNull();
    expect(error.message).toContain("Saving a comment failed");
    expect(error.message).toContain("fetch failed");
  });
});
