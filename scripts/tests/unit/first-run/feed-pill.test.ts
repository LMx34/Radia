// The Feed's notifications pill (NotificationsPill in
// src/features/first-run/feed-pill.tsx), rendered to markup: a bell, "Never
// miss the reveal", "Turn on notifications" in smaller muted text and an
// "Already done" button. Tapping "Already done" confirms only; tapping the
// rest of the pill opens the setup. With `notOn` (after "Already done" on a
// device whose notifications are off), "They’re not on for this device yet"
// takes the place of "Turn on notifications".
// There's no browser here: ../posts/hooks-kit.ts stands in for React's hooks,
// and a tap is passed up from the element tapped through its parents (as a
// browser does) until something stops it.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationsPill } from "@/features/first-run/feed-pill";
import { event, render, resetHooks, words } from "../posts/hooks-kit";

vi.mock("react", async (importOriginal) => {
  const { withTestHooks } = await import("../posts/hooks-kit");
  return withTestHooks(await importOriginal());
});

type Element = { type: unknown; props: Record<string, unknown> & { children?: ReactNode } };

function pill(changes: { notOn?: boolean } = {}) {
  const onOpen = vi.fn();
  const onConfirm = vi.fn();
  const view = render(createElement(NotificationsPill, { onOpen, onConfirm, ...changes }), renderToStaticMarkup);
  return { view, onOpen, onConfirm };
}

const isElement = (node: unknown): node is Element =>
  !!node && typeof node === "object" && "props" in node && "type" in node;

const textOf = (node: unknown) => words(renderToStaticMarkup(node as ReactNode));

// The elements from the top of the tree down to the deepest one passing `test`.
function pathTo(node: unknown, test: (element: Element) => boolean): Element[] | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = pathTo(child, test);
      if (found) return found;
    }
    return null;
  }
  if (!isElement(node)) return null;
  const deeper = pathTo(node.props.children, test);
  if (deeper) return [node, ...deeper];
  return test(node) ? [node] : null;
}

// Taps the deepest element passing `test`: its onClick, then each parent's,
// until one calls stopPropagation. Says whether there was anything to tap.
function tapOn(tree: unknown, test: (element: Element) => boolean): boolean {
  const path = pathTo(tree, test);
  if (!path) return false;
  let stopped = false;
  const tapped = path[path.length - 1];
  for (const element of [...path].reverse()) {
    const onClick = element.props.onClick as ((e: unknown) => void) | undefined;
    if (typeof onClick === "function") {
      onClick(
        event({
          target: tapped,
          stopPropagation() {
            stopped = true;
          },
        }),
      );
    }
    if (stopped) break;
  }
  return true;
}

const hasText = (text: string) => (element: Element) => textOf(element).includes(text);
const classesOf = (element: Element) => String(element.props.className ?? "");

beforeEach(() => resetHooks());

describe("the pill's wording", () => {
  it("says Never miss the reveal, then Turn on notifications underneath", () => {
    const text = words(pill().view.markup());
    expect(text).toContain("Never miss the reveal");
    expect(text).toContain("Turn on notifications");
    expect(text.indexOf("Never miss the reveal")).toBeLessThan(text.indexOf("Turn on notifications"));
  });

  it("shows a bell icon", () => {
    const markup = pill().view.markup();
    expect(words(markup)).toContain("Never miss the reveal");
    expect(/<svg\b/.test(markup) || markup.includes("🔔")).toBe(true);
  });

  it("puts Turn on notifications in muted text", () => {
    const path = pathTo(pill().view.tree(), hasText("Turn on notifications"));
    expect(path, "Turn on notifications is showing").not.toBeNull();
    const muted = (path ?? []).filter((element) => /(^|\s)text-(text-)?muted(\/\d+)?(\s|$)/.test(classesOf(element)));
    expect(muted.length).toBeGreaterThan(0);
    // The title isn't inside that muted text.
    for (const element of muted) expect(textOf(element)).not.toContain("Never miss the reveal");
  });

  it("has an Already done button", () => {
    const { view } = pill();
    const buttons = view.all((found) => found.type === "button" && textOf(found.props.children ?? null) === "Already done");
    expect(buttons).toHaveLength(1);
  });
});

describe("tapping the pill", () => {
  it("Already done confirms and doesn't open the setup", () => {
    const { view, onOpen, onConfirm } = pill();
    const tapped = tapOn(view.tree(), (element) => element.type === "button" && textOf(element) === "Already done");
    expect(tapped, "there's an Already done button").toBe(true);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("tapping Never miss the reveal opens the setup without confirming", () => {
    const { view, onOpen, onConfirm } = pill();
    const tapped = tapOn(view.tree(), hasText("Never miss the reveal"));
    expect(tapped, "Never miss the reveal is showing").toBe(true);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("tapping Turn on notifications opens the setup without confirming", () => {
    const { view, onOpen, onConfirm } = pill();
    const tapped = tapOn(view.tree(), hasText("Turn on notifications"));
    expect(tapped, "Turn on notifications is showing").toBe(true);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("tapping the bell opens the setup without confirming", () => {
    const { view, onOpen, onConfirm } = pill();
    const tapped = tapOn(view.tree(), (element) => element.type === "svg" || textOf(element) === "🔔");
    expect(tapped, "the bell is showing").toBe(true);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("opens nothing and confirms nothing until it's tapped", () => {
    const { view, onOpen, onConfirm } = pill();
    expect(words(view.markup())).toContain("Never miss the reveal");
    expect(onOpen).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe("the pill after Already done on a device whose notifications are off", () => {
  const NOT_ON = "They’re not on for this device yet";

  it("says They’re not on for this device yet in place of Turn on notifications", () => {
    const text = words(pill({ notOn: true }).view.markup());
    expect(text).toContain(NOT_ON);
    expect(text).not.toContain("Turn on notifications");
    expect(text).toContain("Never miss the reveal");
    // And only then.
    for (const before of [pill(), pill({ notOn: false })]) {
      expect(words(before.view.markup())).toContain("Turn on notifications");
      expect(words(before.view.markup())).not.toContain(NOT_ON);
    }
  });

  it("still opens the setup when the message is tapped, and still has Already done", () => {
    const { view, onOpen, onConfirm } = pill({ notOn: true });
    expect(tapOn(view.tree(), hasText(NOT_ON)), "the message is showing").toBe(true);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(tapOn(view.tree(), (element) => element.type === "button" && textOf(element) === "Already done")).toBe(true);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

describe("the pill's look", () => {
  // 44px or more: h-11 and up, or an explicit size of at least 44px.
  const TALL_ENOUGH =
    /(^|\s)(min-)?(h|size)-(1[1-9]|[2-9]\d|\[(4[4-9]|[5-9]\d|\d{3,})px\]|\[2\.75rem\]|\[[3-9](\.\d+)?rem\])(\s|$)/;

  it("gives Already done a touch target at least 44px tall", () => {
    const path = pathTo(pill().view.tree(), (element) => element.type === "button" && textOf(element) === "Already done");
    expect(path, "there's an Already done button").not.toBeNull();
    const button = (path ?? [])[(path ?? []).length - 1];
    expect(button ? classesOf(button) : "").toMatch(TALL_ENOUGH);
  });

  it("uses the colour tokens, never raw hex", () => {
    const markup = pill().view.markup();
    expect(words(markup)).toContain("Never miss the reveal");
    expect(markup).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it("has no festive decorations", () => {
    const markup = pill().view.markup();
    expect(words(markup)).toContain("Never miss the reveal");
    expect(markup).not.toMatch(/christmas:|new-year:/);
  });

  it("only animates when motion isn't reduced", () => {
    const markup = pill().view.markup();
    expect(words(markup)).toContain("Never miss the reveal");
    const classes = [...markup.matchAll(/class="([^"]*)"/g)].flatMap(([, value]) => value.split(/\s+/)).filter(Boolean);
    const utility = (token: string) => token.slice(token.lastIndexOf(":") + 1);
    for (const token of classes) {
      const base = utility(token);
      if (base.startsWith("animate-") && base !== "animate-none") {
        expect(token.includes("motion-safe:") || classes.includes("motion-reduce:animate-none"), token).toBe(true);
      }
      if (base.startsWith("transition") && base !== "transition-none") {
        expect(token.includes("motion-safe:") || classes.includes("motion-reduce:transition-none"), token).toBe(true);
      }
    }
  });
});
