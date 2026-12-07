// An invite card's picture (src/app/(auth)/invite-preview/[kind]/[code]/card/[version]/route.tsx).
// Vercel keeps each picture by its whole address, so the route draws only at
// the one proper address for a code, and sends every other way of writing it
// there first, without drawing.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/(auth)/invite-preview/[kind]/[code]/card/[version]/route";
import { GENERAL_CARD, cardVersion } from "@/features/codes/invite-preview";
import { fake } from "../support/fake-supabase";

const draw = vi.hoisted(() => vi.fn(() => new Response("png", { status: 200 })));
vi.mock("@/features/codes/share-card/draw", () => ({ drawShareCard: draw }));

const SAM = { kind: "person", name: "Sam" } as const;
const CLUB = { kind: "group", name: "Sunday Club" } as const;
const SAM_CARD = `/invite-preview/add/K7MP3QXR/card/${cardVersion(SAM)}`;
const CLUB_CARD = `/invite-preview/join/K7MP3QXR/card/${cardVersion(CLUB)}`;

function codeBelongsTo(invite: { kind: "person" | "group"; name: string } | null) {
  fake().answer("rpc:check_code", { data: invite ? [{ kind: invite.kind, target_name: invite.name }] : [] });
}

function get(kind: string, code: string, version: string) {
  const path = `/invite-preview/${kind}/${code}/card/${version}`;
  return GET(new NextRequest(`https://radia.test${path}`), {
    params: Promise.resolve({ kind, code, version }),
  });
}

function sentTo(response: Response) {
  return response.status === 307 ? new URL(response.headers.get("location") ?? "none:").pathname : null;
}

beforeEach(() => draw.mockClear());

describe("an invite card's picture", () => {
  it("is drawn at its proper address", async () => {
    codeBelongsTo(SAM);
    const response = await get("add", "K7MP3QXR", cardVersion(SAM));
    expect(response.status).toBe(200);
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it("sends a code written another way to the proper address, without drawing", async () => {
    for (const code of ["k7mp3qxr", "K7MP-3QXR", "k7-mp-3q-xr", "K7MP3QX-R"]) {
      codeBelongsTo(SAM);
      expect(sentTo(await get("add", code, cardVersion(SAM))), code).toBe(SAM_CARD);
    }
    expect(draw).not.toHaveBeenCalled();
  });

  it("sends a person's code under /join, or a group's under /add, to the right one, without drawing", async () => {
    codeBelongsTo(SAM);
    expect(sentTo(await get("join", "K7MP3QXR", cardVersion(SAM)))).toBe(SAM_CARD);
    codeBelongsTo(CLUB);
    expect(sentTo(await get("add", "K7MP3QXR", cardVersion(CLUB)))).toBe(CLUB_CARD);
    expect(draw).not.toHaveBeenCalled();
  });

  it("sends a fingerprint that no longer matches the name to the general card, without drawing", async () => {
    codeBelongsTo(SAM);
    expect(sentTo(await get("add", "K7MP3QXR", cardVersion({ kind: "person", name: "Samantha" })))).toBe(GENERAL_CARD);
    expect(draw).not.toHaveBeenCalled();
  });

  it("sends a code that doesn't match anyone to the general card, without drawing", async () => {
    codeBelongsTo(null);
    expect(sentTo(await get("add", "ZZZZ2222", cardVersion(SAM)))).toBe(GENERAL_CARD);
    expect(draw).not.toHaveBeenCalled();
  });

  it("sends a code it couldn't look up (a database error) to the general card, without drawing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:check_code", { data: null, error: { code: "57014", message: "timeout" } });
    expect(sentTo(await get("add", "K7MP3QXR", cardVersion(SAM)))).toBe(GENERAL_CARD);
    expect(draw).not.toHaveBeenCalled();
  });

  it("says 'not found' for anything but add or join", async () => {
    expect((await get("invite", "K7MP3QXR", cardVersion(SAM))).status).toBe(404);
    expect(fake().wasCalled("rpc:check_code")).toBe(false);
  });
});
