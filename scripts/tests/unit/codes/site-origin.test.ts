// Radia's own address, worked out from the request, for invite links and QR
// codes (src/features/codes/site.ts). A forged header must never put
// someone else's site into an invite link.
import { describe, expect, it } from "vitest";
import { getSiteOrigin } from "@/features/codes/site";
import { setRequestHeaders } from "../support/next";

describe("getSiteOrigin", () => {
  it("uses the forwarded host and protocol, as on Vercel", async () => {
    setRequestHeaders({ "x-forwarded-host": "radia-omega.vercel.app", "x-forwarded-proto": "https", host: "internal:3000" });
    expect(await getSiteOrigin()).toBe("https://radia-omega.vercel.app");
  });

  it("takes the first of several forwarded values", async () => {
    setRequestHeaders({ "x-forwarded-host": "radia.example, proxy.internal", "x-forwarded-proto": "https, http" });
    expect(await getSiteOrigin()).toBe("https://radia.example");
  });

  it("falls back to the host header", async () => {
    setRequestHeaders({ host: "radia.example" });
    expect(await getSiteOrigin()).toBe("https://radia.example");
  });

  it("uses http on this computer", async () => {
    setRequestHeaders({ host: "localhost:3000" });
    expect(await getSiteOrigin()).toBe("http://localhost:3000");
    setRequestHeaders({ host: "127.0.0.1:3000" });
    expect(await getSiteOrigin()).toBe("http://127.0.0.1:3000");
  });

  it("ignores a forged host that could point somewhere else", async () => {
    for (const forged of ["evil.example/path", "user@evil.example", "evil.example:abc", "evil example", "evil.example\\x"]) {
      setRequestHeaders({ "x-forwarded-host": forged, host: "radia.example" });
      expect(await getSiteOrigin(), forged).toBe("https://radia.example");
    }
  });

  it("ignores a protocol other than http or https", async () => {
    setRequestHeaders({ host: "radia.example", "x-forwarded-proto": "javascript" });
    expect(await getSiteOrigin()).toBe("https://radia.example");
  });

  it("falls back to this computer when there's no usable host at all", async () => {
    setRequestHeaders({ host: "evil.example/x" });
    expect(await getSiteOrigin()).toBe("http://localhost:3000");
  });
});
