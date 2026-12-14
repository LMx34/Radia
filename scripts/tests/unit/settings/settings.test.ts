// Settings (src/features/settings/): changing your name, and your profile
// photo, whose type is read from the file itself, never trusted from the
// browser.
import { describe, expect, it, vi } from "vitest";
import { removePhoto, updateDisplayName, uploadPhoto } from "@/features/settings/actions";
import { imageKind } from "@/features/settings/photo-kind";
import { fake } from "../support/fake-supabase";
import { nextState } from "../support/next";
import { signIn, signOut, testUser } from "../support/user";

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const WEBP = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50];
const OLD_PHOTO = `${testUser.id}/old.jpg`;

function nameForm(displayName: string) {
  const data = new FormData();
  data.set("displayName", displayName);
  return data;
}

function photoForm(bytes: number[] | Uint8Array, type = "image/jpeg") {
  const data = new FormData();
  data.set("photo", new File([new Uint8Array(bytes)], "photo", { type }));
  return data;
}

describe("imageKind", () => {
  it("knows JPEG, PNG and WebP from their first bytes", () => {
    expect(imageKind(new Uint8Array(JPEG))).toEqual({ type: "image/jpeg", extension: "jpg" });
    expect(imageKind(new Uint8Array(PNG))).toEqual({ type: "image/png", extension: "png" });
    expect(imageKind(new Uint8Array(WEBP))).toEqual({ type: "image/webp", extension: "webp" });
  });

  it("refuses anything else, however it's named", () => {
    const text = (value: string) => new TextEncoder().encode(value);
    expect(imageKind(text("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"))).toBeNull();
    expect(imageKind(text("<!doctype html><html>"))).toBeNull();
    expect(imageKind(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]))).toBeNull(); // a WAV
    expect(imageKind(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBeNull(); // a GIF
    expect(imageKind(new Uint8Array([]))).toBeNull();
    expect(imageKind(new Uint8Array([0xff, 0xd8]))).toBeNull();
  });
});

describe("changing your name", () => {
  it("saves your tidied name, and refreshes the page", async () => {
    expect(await updateDisplayName({}, nameForm("  Sam   Smith "))).toEqual({ saved: true, values: { displayName: "Sam Smith" } });
    expect(fake().argsOf("table:profiles", "update")).toEqual([{ display_name: "Sam Smith" }]);
    expect(fake().argsOf("table:profiles", "eq")).toEqual(["id", testUser.id]);
    expect(nextState.refreshes).toBe(1);
  });

  it("needs a name", async () => {
    expect((await updateDisplayName({}, nameForm("   "))).error).toBe("Please enter your name.");
    expect(fake().wasCalled("table:profiles")).toBe(false);
  });

  it("allows 30 characters, counting an emoji as one, and refuses 31", async () => {
    expect((await updateDisplayName({}, nameForm("🎸".repeat(30)))).saved).toBe(true);
    expect((await updateDisplayName({}, nameForm("a".repeat(31)))).error).toBe("Please keep your name to 30 characters or fewer.");
  });

  it("says when it couldn't be saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("table:profiles", { error: { code: "23514", message: "check" } });
    expect((await updateDisplayName({}, nameForm("Sam"))).error).toBe("We couldn’t save your name. Please try again.");
  });

  it("sends logged-out visitors to log in", async () => {
    signOut();
    await expect(updateDisplayName({}, nameForm("Sam"))).rejects.toMatchObject({ url: "/login" });
  });

  // Unique display names: the database refuses a name someone else has
  // (ignoring case) with unique_violation, 23505.
  it("says a name is taken when the database refuses it as a duplicate, keeping what was typed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("table:profiles", { error: { code: "23505", message: "duplicate key value violates unique constraint" } });
    expect(await updateDisplayName({}, nameForm("  Sam   Smith "))).toEqual({
      error: "That name’s already taken. Please choose another.",
      values: { displayName: "Sam Smith" },
    });
  });

  it("keeps the existing message for other errors, never the taken message", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("table:profiles", { error: { code: "23514", message: "check" } }, { error: { code: "23505", message: "duplicate key" } });
    expect(await updateDisplayName({}, nameForm("Sam"))).toEqual({
      error: "We couldn’t save your name. Please try again.",
      values: { displayName: "Sam" },
    });
    expect((await updateDisplayName({}, nameForm("Sam"))).error).toBe("That name’s already taken. Please choose another.");
  });
});

describe("uploading a photo", () => {
  it("stores it in your own folder under a new name, with the type read from the file", async () => {
    expect(await uploadPhoto({}, photoForm(PNG, "image/jpeg"))).toEqual({ saved: true });
    const [path, , options] = fake().argsOf("storage:avatars:upload", "upload") as [string, Uint8Array, { contentType: string }];
    expect(path).toMatch(new RegExp(`^${testUser.id}/[0-9a-f-]{36}\\.png$`));
    expect(options).toEqual({ contentType: "image/png" });
    expect(fake().argsOf("table:profiles", "update")).toEqual([{ avatar_url: path }]);
  });

  it("refuses no photo, an empty one, one over 2 MB, or something that isn't a photo", async () => {
    expect((await uploadPhoto({}, new FormData())).error).toBe("Please choose a photo.");
    expect((await uploadPhoto({}, photoForm([]))).error).toBe("Please choose a photo.");
    const big = new Uint8Array(2 * 1024 * 1024 + 1);
    big.set(JPEG);
    expect((await uploadPhoto({}, photoForm(big))).error).toBe("That photo is too big. Please choose a smaller one.");
    expect((await uploadPhoto({}, photoForm([...new TextEncoder().encode("<svg/>")], "image/svg+xml"))).error).toMatch(
      /doesn’t look like a photo/,
    );
    expect(fake().wasCalled("storage:avatars:upload")).toBe(false);
  });

  it("removes your old photo only once the new one is in place", async () => {
    signIn({ photo: OLD_PHOTO });
    await uploadPhoto({}, photoForm(JPEG));
    const order = fake().calls.map((call) => call.key + ":" + call.method);
    expect(order).toContain("storage:avatars:remove:remove");
    expect(order.indexOf("table:profiles:update")).toBeLessThan(order.indexOf("storage:avatars:remove:remove"));
    expect(fake().argsOf("storage:avatars:remove", "remove")).toEqual([[OLD_PHOTO]]);
  });

  it("keeps your old photo, and tidies away the new upload, if your profile can't be updated", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    signIn({ photo: OLD_PHOTO });
    fake().answer("table:profiles", { error: { code: "23514", message: "check" } });
    expect((await uploadPhoto({}, photoForm(JPEG))).error).toBe("We couldn’t save your photo. Please try again.");
    const [uploadedPath] = fake().argsOf("storage:avatars:upload", "upload") as [string];
    expect(fake().argsOf("storage:avatars:remove", "remove")).toEqual([[uploadedPath]]);
    expect(JSON.stringify(fake().callsFor("storage:avatars:remove"))).not.toContain(OLD_PHOTO);
  });

  it("says when the upload fails, without touching your profile", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("storage:avatars:upload", { error: { message: "full" } });
    expect((await uploadPhoto({}, photoForm(JPEG))).error).toBe("We couldn’t upload your photo. Please try again.");
    expect(fake().wasCalled("table:profiles")).toBe(false);
  });
});

describe("removing your photo", () => {
  it("does nothing if you haven't got one", async () => {
    await removePhoto();
    expect(fake().calls).toEqual([]);
  });

  it("clears your profile's photo, then deletes the file", async () => {
    signIn({ photo: OLD_PHOTO });
    await removePhoto();
    expect(fake().argsOf("table:profiles", "update")).toEqual([{ avatar_url: null }]);
    expect(fake().argsOf("storage:avatars:remove", "remove")).toEqual([[OLD_PHOTO]]);
  });

  it("keeps the file if your profile couldn't be changed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    signIn({ photo: OLD_PHOTO });
    fake().answer("table:profiles", { error: { code: "XX000", message: "down" } });
    await removePhoto();
    expect(fake().wasCalled("storage:avatars:remove")).toBe(false);
  });
});
