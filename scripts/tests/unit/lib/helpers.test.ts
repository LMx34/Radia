// Small shared helpers: codes, invite paths, IDs, name searches, group
// colours and the pages the Home Screen app may go back to.
import { describe, expect, it } from "vitest";
import { cleanCode, codePath, formatCode, isCode, isInvitePath } from "@/features/codes/codes";
import { cleanNameQuery, isRelation, MAX_NAME_SEARCH_LENGTH } from "@/features/people/friend-requests";
import { colourOf, GROUP_COLOURS } from "@/features/people/groups";
import { RESUMABLE_PATH } from "@/features/navigation/resume";
import { isUuid } from "@/lib/ids";
import { characterCount, typedLimit } from "@/lib/text-length";

const ID = "3f2b6c1e-8a4d-4f0e-9b7a-2c5d1e9f0a12";

describe("codes", () => {
  it("tidies what people type: lower case, spaces and dashes", () => {
    expect(cleanCode(" k7mp-3qxr ")).toBe("K7MP3QXR");
    expect(cleanCode("k7 mp 3q xr")).toBe("K7MP3QXR");
  });

  it("accepts 8 letters and digits, leaving out the easily confused ones", () => {
    expect(isCode("K7MP3QXR")).toBe(true);
    for (const confusable of ["0", "O", "1", "I", "L"]) {
      expect(isCode(`K7MP3QX${confusable}`), confusable).toBe(false);
    }
  });

  it("refuses the wrong length or lower case", () => {
    expect(isCode("K7MP3QX")).toBe(false);
    expect(isCode("K7MP3QXRR")).toBe(false);
    expect(isCode("k7mp3qxr")).toBe(false);
    expect(isCode("")).toBe(false);
  });

  it("shows a code in two halves", () => {
    expect(formatCode("K7MP3QXR")).toBe("K7MP-3QXR");
  });

  it("points people at /add/ and groups at /join/", () => {
    expect(codePath("person", "K7MP3QXR")).toBe("/add/K7MP3QXR");
    expect(codePath("group", "K7MP3QXR")).toBe("/join/K7MP3QXR");
  });
});

describe("invite paths (where log-in may send you back to)", () => {
  it("allows only /add/CODE and /join/CODE", () => {
    expect(isInvitePath("/add/K7MP3QXR")).toBe(true);
    expect(isInvitePath("/join/k7mp-3qxr")).toBe(true);
  });

  it("refuses anything that could lead elsewhere", () => {
    for (const path of [
      "//evil.example",
      "https://evil.example/add/X",
      "/add/../settings",
      "/add/X/../../settings",
      "/add/X?next=//evil",
      "/add/",
      `/add/${"A".repeat(21)}`,
      "/settings",
      "add/X",
      " /add/X",
      "/add/X\n",
    ]) {
      expect(isInvitePath(path), JSON.stringify(path)).toBe(false);
    }
  });
});

describe("IDs", () => {
  it("knows a UUID when it sees one, in either case", () => {
    expect(isUuid(ID)).toBe(true);
    expect(isUuid(ID.toUpperCase())).toBe(true);
  });

  it("refuses anything else", () => {
    for (const value of ["", "abc", `${ID}x`, ` ${ID}`, ID.replaceAll("-", ""), "../etc/passwd"]) {
      expect(isUuid(value), value).toBe(false);
    }
  });
});

describe("name searches", () => {
  it("tidies spaces the way the database does", () => {
    expect(cleanNameQuery("  sam   smith \n")).toBe("sam smith");
  });

  it("is cut to the longest search allowed", () => {
    expect(cleanNameQuery("a".repeat(80))).toHaveLength(MAX_NAME_SEARCH_LENGTH);
  });

  it("only accepts the relations the database reports", () => {
    for (const relation of ["friend", "received", "sent", "none"]) expect(isRelation(relation)).toBe(true);
    for (const relation of ["Friend", "blocked", "", null, 1, undefined]) expect(isRelation(relation)).toBe(false);
  });
});

describe("group colours", () => {
  it("gives each known colour, and blue for anything else", () => {
    expect(colourOf("coral")).toBe(GROUP_COLOURS.coral);
    expect(colourOf("nonsense")).toBe(GROUP_COLOURS.blue);
    expect(colourOf("toString")).toBe(GROUP_COLOURS.blue);
  });
});

describe("pages the Home Screen app may go back to", () => {
  it("includes the main pages, a person, a group and a post", () => {
    for (const path of ["/feed", "/people", "/pick", "/settings", `/people/${ID}`, `/groups/${ID}`, `/posts/${ID}`]) {
      expect(RESUMABLE_PATH.test(path), path).toBe(true);
    }
  });

  it("leaves out Home, log-in, the reveal replay and anything off-site", () => {
    for (const path of ["/", "/login", "/feed?reveal=1", "/feed/", `/posts/${ID}/x`, "//evil.example", "/people/abc", `/people/${"-".repeat(36)}`]) {
      expect(RESUMABLE_PATH.test(path), path).toBe(false);
    }
  });
});

describe("text lengths", () => {
  it("count an emoji (even a combined one's parts) the way the database does", () => {
    expect(characterCount("Sam")).toBe(3);
    expect(characterCount("🎸")).toBe(1);
    expect("🎸".length).toBe(2);
    expect(characterCount("é")).toBe(1);
  });

  it("let text boxes take twice the real limit, since the browser counts an emoji as two", () => {
    expect(typedLimit(30)).toBe(60);
    expect("🎸".repeat(30).length).toBeLessThanOrEqual(typedLimit(30));
  });
});
