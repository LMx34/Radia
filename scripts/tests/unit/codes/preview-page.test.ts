// The details of an invite link's preview page (src/app/(auth)/invite-preview/[kind]/[code]/page.tsx)
// when the code can't be looked up: the general invitation, never an error
// and never a name. (From the code-reviewer's checks, December 2026.)
import { describe, expect, it, vi } from "vitest";
import { generateMetadata } from "@/app/(auth)/invite-preview/[kind]/[code]/page";
import { GENERAL_CARD } from "@/features/codes/invite-preview";
import { fake } from "../support/fake-supabase";
import { setRequestHeaders } from "../support/next";

vi.mock("@/features/codes/share-card/draw", () => ({ drawShareCard: vi.fn() }));

function detailsFor(kind: string, code: string) {
  return generateMetadata({
    params: Promise.resolve({ kind, code }),
    searchParams: Promise.resolve({}),
  } as unknown as Parameters<typeof generateMetadata>[0]);
}

describe("an invite link's preview page, when the code can't be looked up", () => {
  it("gives the general invitation and its picture after a database error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setRequestHeaders({ host: "radia.test", "x-forwarded-proto": "https" });
    fake().answer("rpc:check_code", { data: null, error: { code: "57014", message: "timeout" } });
    const details = await detailsFor("add", "K7MP3QXR");
    expect(details.openGraph?.title).toBe("You’ve been invited to Radia");
    const images = details.openGraph?.images as { url: string }[];
    expect(new URL(images[0].url).pathname).toBe(GENERAL_CARD);
  });

  it("never asks the database about a code that can't be one", async () => {
    setRequestHeaders({ host: "radia.test" });
    const details = await detailsFor("join", "AAAAAAAAAAAAAAAAAAAA");
    expect(details.openGraph?.title).toBe("You’ve been invited to Radia");
    expect(fake().wasCalled("rpc:check_code")).toBe(false);
  });
});
