// Opening the weekly reports' pages in tests, on top of ./chat-screen.ts.
//
//   const screen = await openScreen(await inLayout(await withDate(AgentsReportPage, "2027-01-03")));
import { expect } from "vitest";
import { all, hasClass, type Node } from "../admin/outline";
import type { openScreen } from "./chat-screen";

type Screen = Awaited<ReturnType<typeof openScreen>>;

// A page that may be async, and whose address may have a date in it
// (reports/[date]), as the pretend server can draw it.
export async function withDate(Page: unknown, date?: string): Promise<unknown> {
  const { jsx } = await import("react/jsx-runtime");
  return function PageForDate(props: object) {
    return jsx(Page as never, { ...props, params: Promise.resolve(date === undefined ? {} : { date }) } as never);
  };
}

// Marks the page's one recommendation the way the page offers: the note may
// be there from the start, or come once Done (say) is pressed, and then be saved.
export async function mark(screen: Screen, status: RegExp, note: string, called: () => boolean) {
  const press = async (label: RegExp) => {
    const [found] = screen.labels(label);
    expect(found, `there should be a button like ${label}`).toBeDefined();
    await screen.press(new RegExp(`^${found.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  };
  const hasBox = () => all(screen.page(), "textarea").length > 0;
  let typed = hasBox();
  if (typed) screen.type(note);
  await press(status);
  if (!typed && !called()) {
    expect(hasBox(), "there should be somewhere for a note").toBe(true);
    screen.type(note);
    typed = true;
  }
  // Saved with its own button, or by pressing the same one again.
  if (!called()) await press(screen.labels(/^(save|confirm)/i).length > 0 ? /^(save|confirm)/i : status);
  expect(typed, "the note should have been asked for").toBe(true);
}

// The tables that could make the whole page scroll sideways on a phone: those
// with nothing round them that scrolls instead.
export const wideTables = (page: Node): Node[] => {
  const scrolls = (node: Node) => hasClass(node, "overflow-x-auto") || hasClass(node, "overflow-auto") || hasClass(node, "sr-only");
  const look = (node: Node): Node[] => (scrolls(node) ? [] : node.children.flatMap((child) => (typeof child === "string" ? [] : child.tag === "table" && !scrolls(child) ? [child] : look(child))));
  return look(page);
};
