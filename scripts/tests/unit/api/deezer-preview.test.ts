// Playing a Deezer preview (src/app/api/previews/deezer/[id]/route.ts).
// Deezer's preview addresses run out, so the browser asks this route, which
// fetches a fresh one and sends the browser there. Logged-in people only,
// and it only ever sends them to the address Deezer gave.
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/previews/deezer/[id]/route";
import { signOut } from "../support/user";

const deezer = vi.hoisted(() => ({ getFreshDeezerPreviewUrl: vi.fn() }));
vi.mock("@/lib/music/providers/deezer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/music/providers/deezer")>()),
  getFreshDeezerPreviewUrl: deezer.getFreshDeezerPreviewUrl,
}));

const PREVIEW = "https://cdnt-preview.dzcdn.net/api/1/1/a/b/c/0/brightside.mp3?hdnea=exp=1";

function get(id: string) {
  const request = new NextRequest(`https://radia.test/api/previews/deezer/${encodeURIComponent(id)}`);
  return GET(request, { params: Promise.resolve({ id }) });
}

describe("the Deezer preview route", () => {
  it("refuses logged-out visitors, without asking Deezer", async () => {
    signOut();
    deezer.getFreshDeezerPreviewUrl.mockResolvedValue(PREVIEW);
    const response = await get("3135556");
    expect(response.status).toBe(401);
    expect(deezer.getFreshDeezerPreviewUrl).not.toHaveBeenCalled();
  });

  it("sends the browser to the fresh preview, and lets it keep that for 10 minutes", async () => {
    deezer.getFreshDeezerPreviewUrl.mockResolvedValue(PREVIEW);
    const response = await get("3135556");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(PREVIEW);
    expect(response.headers.get("cache-control")).toBe("private, max-age=600");
    expect(deezer.getFreshDeezerPreviewUrl).toHaveBeenCalledWith("3135556");
  });

  it("says 'not found' for an ID that isn't digits", async () => {
    deezer.getFreshDeezerPreviewUrl.mockResolvedValue(PREVIEW);
    for (const id of ["abc", "12a", "../1", "-1", "1 2"]) {
      const response = await get(id);
      expect(response.status, id).toBe(404);
      expect(response.headers.get("location"), id).toBeNull();
    }
  });

  it("says 'not found' when Deezer has no preview for it (an expired or removed track)", async () => {
    deezer.getFreshDeezerPreviewUrl.mockResolvedValue(null);
    const response = await get("3135556");
    expect(response.status).toBe(404);
    expect(response.headers.get("location")).toBeNull();
    expect(deezer.getFreshDeezerPreviewUrl).toHaveBeenCalledWith("3135556");
  });
});
