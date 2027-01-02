// Draws a page with async server components and lets a test press its buttons,
// on top of ../posts/hooks-kit.ts (which draws only ordinary components).
//
//   vi.mock("react", async (original) => (await import("../posts/hooks-kit")).withTestHooks(await original()));
//   vi.mock("react/jsx-runtime", async (original) => (await import("./server-tree")).withAsyncComponents(await original()));
//   vi.mock("react/jsx-dev-runtime", …the same…);
//
//   const page = await openTree(AdminAgentsPage);
//   await page.press("Sync now");
// (Never "react/jsx-runtime" here: its stand-in waits for this file.)
import { createElement, useRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect } from "vitest";
import { event, render, settle, words, type Found } from "../posts/hooks-kit";

type Component = (props: unknown) => unknown;
let loading: Promise<unknown>[] = [];

// Draws nothing for an async component until it has loaded, then what it gave.
const drawn = new WeakMap<Component, Component>();
function asOrdinary(type: unknown): unknown {
  if (typeof type !== "function" || type.constructor.name !== "AsyncFunction") return type;
  const component = type as Component;
  if (!drawn.has(component)) {
    drawn.set(component, function Loaded(props) {
      const held = useRef<{ node: unknown } | null>(null);
      if (!held.current) {
        const kept = { node: null as unknown };
        held.current = kept;
        loading.push(Promise.resolve(component(props)).then((node) => void (kept.node = node)));
      }
      return held.current.node;
    });
  }
  return drawn.get(component);
}

export function withAsyncComponents<T extends Record<string, unknown>>(runtime: T): T {
  const changed = Object.entries(runtime).map(([name, value]) =>
    name.startsWith("jsx") && typeof value === "function" ? [name, (type: unknown, ...rest: unknown[]) => value(asOrdinary(type), ...rest)] : [name, value],
  );
  return Object.fromEntries(changed) as T;
}

export async function openTree(Page: unknown, search: Record<string, string> = {}) {
  loading = [];
  const view = render(createElement(asOrdinary(Page) as never, { searchParams: Promise.resolve(search), params: Promise.resolve({}) } as never), renderToStaticMarkup);
  view.tree();
  // One round for each async component inside another.
  for (let round = 0; loading.length > 0; round += 1) {
    if (round === 20) throw new Error("The page never finished loading.");
    await Promise.all(loading.splice(0));
    view.tree();
  }

  const isButton = (label: string) => (found: Found) => found.type === "button" && words(renderToStaticMarkup(found.props.children)) === label;
  const holds = (node: unknown, test: (found: Found) => boolean): boolean => {
    if (Array.isArray(node)) return node.some((child) => holds(child, test));
    if (typeof node !== "object" || node === null || !("props" in node)) return false;
    const { type, props } = node as { type: unknown; props: Found["props"] };
    return test({ type: String(type), props }) || holds(props.children, test);
  };
  return {
    // The page as it is now.
    view,
    // Presses a button as a browser would: its own handler, then, if it's a
    // form's, sending the form.
    async press(label: string) {
      const buttons = view.all(isButton(label));
      expect(buttons, `there should be one “${label}” button`).toHaveLength(1);
      const { onClick, formAction, type = "submit" } = buttons[0].props;
      if (typeof onClick === "function") onClick(event());
      const form = view.all((found) => found.type === "form" && holds(found.props.children, isButton(label)))[0];
      if (form && type === "submit") {
        const send = formAction ?? form.props.action;
        if (typeof form.props.onSubmit === "function") form.props.onSubmit(event());
        if (typeof send === "function") await send(new FormData());
      }
      await settle();
    },
  };
}
