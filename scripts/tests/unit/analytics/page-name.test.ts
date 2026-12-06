// The page's name recorded with page-load timings (src/features/analytics/page-name.ts).
import { describe, expect, it } from "vitest";
import { pageName } from "@/features/analytics/page-name";

describe("pageName", () => {
  it.each([
    ["/", "home"],
    ["/feed", "feed"],
    ["/posts/0b7c2a7e-6d3f-4c1e-9a55-1c2d3e4f5a6b", "post"],
    ["/people", "people"],
    ["/people/0b7c2a7e-6d3f-4c1e-9a55-1c2d3e4f5a6b", "profile"],
    ["/groups/0b7c2a7e-6d3f-4c1e-9a55-1c2d3e4f5a6b", "group"],
    ["/settings", "settings"],
    ["/pick", "pick"],
    ["/add/ABCD2345", "invite"],
    ["/join/ABCD2345", "invite"],
    ["/login", "login"],
    ["/signup", "signup"],
    ["/admin", "admin"],
  ])("names %s as %s", (path, name) => {
    expect(pageName(path)).toBe(name);
  });

  it("names everything under /admin as admin", () => {
    expect(pageName("/admin/users")).toBe("admin");
    expect(pageName("/admin/performance")).toBe("admin");
    expect(pageName("/admin/users/anything/else")).toBe("admin");
  });

  it("names anything else as other", () => {
    for (const path of ["/nonsense", "/feeds", "/administrator", "/api/search", "/posts", "/groups"]) {
      expect(pageName(path), path).toBe("other");
    }
  });

  it("ignores a trailing slash", () => {
    expect(pageName("/feed/")).toBe("feed");
    expect(pageName("/people/abc/")).toBe("profile");
    expect(pageName("/admin/")).toBe("admin");
  });

  it("ignores a query string and anything after #", () => {
    expect(pageName("/feed?x=1")).toBe("feed");
    expect(pageName("/settings#notifications")).toBe("settings");
    expect(pageName("/?from=install")).toBe("home");
    expect(pageName("/people/abc?tab=picks#top")).toBe("profile");
  });

  it("only ever gives a name that's a valid timing detail", () => {
    for (const path of ["/", "/feed", "/posts/x", "/people", "/people/x", "/groups/x", "/settings", "/pick", "/add/X", "/join/X", "/login", "/signup", "/admin", "/nonsense"]) {
      expect(pageName(path), path).toMatch(/^[a-z0-9-]{1,32}$/);
    }
  });
});
