// Whether the previews are muted, remembered on this device (src/features/mix/mute.ts).
import { describe, expect, it, vi } from "vitest";
import { MUTE_KEY, readMuted, writeMuted } from "@/features/mix/mute";

const holding = (value: string | null) => ({ getItem: vi.fn((key: string) => (key === "radia:mix-muted" ? value : "1")) });

describe("MUTE_KEY", () => {
  it("is radia:mix-muted", () => {
    expect(MUTE_KEY).toBe("radia:mix-muted");
  });
});

describe("readMuted", () => {
  it("is true only when the stored value is \"1\"", () => {
    const storage = holding("1");
    expect(readMuted(storage)).toBe(true);
    expect(storage.getItem).toHaveBeenCalledWith("radia:mix-muted");
  });

  it("is false when nothing is stored", () => {
    expect(readMuted(holding(null))).toBe(false);
  });

  it("is false for any other stored value", () => {
    for (const value of ["0", "true", "", "11", " 1"]) expect(readMuted(holding(value)), JSON.stringify(value)).toBe(false);
  });

  it("is false with no storage", () => {
    expect(readMuted(null)).toBe(false);
  });

  it("is false when the storage throws", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readMuted(broken)).toBe(false);
  });
});

describe("writeMuted", () => {
  it("stores \"1\" under the key when muted", () => {
    const storage = { setItem: vi.fn(), removeItem: vi.fn() };
    writeMuted(storage, true);
    expect(storage.setItem).toHaveBeenCalledWith("radia:mix-muted", "1");
    expect(storage.removeItem).not.toHaveBeenCalled();
  });

  it("removes the key when not muted", () => {
    const storage = { setItem: vi.fn(), removeItem: vi.fn() };
    writeMuted(storage, false);
    expect(storage.removeItem).toHaveBeenCalledWith("radia:mix-muted");
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it("never throws, with no storage or a storage that refuses", () => {
    const refusing = {
      setItem: vi.fn(() => {
        throw new Error("full");
      }),
      removeItem: vi.fn(() => {
        throw new Error("blocked");
      }),
    };
    expect(() => writeMuted(null, true)).not.toThrow();
    expect(() => writeMuted(refusing, true)).not.toThrow();
    expect(() => writeMuted(refusing, false)).not.toThrow();
    // …and it did try, so this isn't a silent no-op.
    expect(refusing.setItem).toHaveBeenCalledWith("radia:mix-muted", "1");
    expect(refusing.removeItem).toHaveBeenCalledWith("radia:mix-muted");
  });

  it("reads back what it wrote", () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
    };
    writeMuted(storage, true);
    expect(readMuted(storage)).toBe(true);
    writeMuted(storage, false);
    expect(readMuted(storage)).toBe(false);
    expect(data.size).toBe(0);
  });
});
