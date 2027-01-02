// The admin centre's tabs (src/features/admin/nav.tsx) include Radia Agents.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { AdminNav } from "@/features/admin/nav";
import { all, parse, wordsOf } from "./outline";

const at = vi.hoisted(() => ({ path: "/admin/agents" }));
vi.mock("next/link", async () => ({ default: (await import("./draw-page")).Link }));
vi.mock("next/navigation", async () => ({ ...(await import("./draw-page")).navigation, usePathname: () => at.path }));

const tabs = (path: string) => {
  at.path = path;
  return all(parse(renderToStaticMarkup(createElement(AdminNav))), "a");
};

it("has a Radia Agents tab, marked as the current one only on its own page", () => {
  const tab = (path: string) => tabs(path).filter((link) => link.attributes.href === "/admin/agents");
  expect(tab("/admin/agents").map(wordsOf)).toEqual(["Radia Agents"]);
  expect(tab("/admin/agents")[0].attributes["aria-current"]).toBe("page");
  expect(tab("/admin")[0].attributes["aria-current"]).toBeUndefined();
});

it.each(["/admin/agents/plans", "/admin/agents/data"])("keeps the Radia Agents tab marked as the current one on %s", (path) => {
  const current = tabs(path).filter((link) => link.attributes["aria-current"] === "page");
  expect(current.map(wordsOf)).toEqual(["Radia Agents"]);
});
