// Using the chat and plans pages as a person would: reading them, typing,
// pressing and confirming. There's no browser here, so the pages are drawn by
// ./server-tree.ts, which never runs effects and has no real elements (refs
// stay empty). So what's typed must be kept in state, and a message is sent
// from a button or a form's handler.
//
//   vi.mock(…the same as in sync-button.test.ts…);
//   const screen = await openScreen(AdminAgentsPage, { chat: id });
//   screen.type("How many accounts are there?"); await screen.send();
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, vi } from "vitest";
import type { ChatEvent } from "@/features/agents/answer";
import { parse, all, wordsOf, type Node } from "../admin/outline";
import { event, settle, textOf, words, type Found } from "../posts/hooks-kit";
import { openTree } from "./server-tree";

const LAYOUT = fileURLToPath(new URL("../../../../src/app/admin/agents/layout.tsx", import.meta.url));

// A page inside the tab's own layout, if it has one.
export async function inLayout(Page: unknown): Promise<unknown> {
  if (!existsSync(LAYOUT)) return Page;
  const { default: Layout } = (await import(/* @vite-ignore */ LAYOUT)) as { default: (props: { children: ReactNode }) => ReactNode };
  return function PageInLayout(props: object) {
    return createElement(Layout as never, null, createElement(Page as never, props as never));
  };
}

const SEND = /^(send|ask)\b/i;
const labelOf = ({ props }: Found) => String(props["aria-label"] ?? "") || textOf(props.children, renderToStaticMarkup);

// The browser's parts a page may use.
export const browser = {
  confirm: vi.fn(() => false),
  copied: [] as string[],
  reset() {
    browser.copied = [];
    browser.confirm.mockReset().mockReturnValue(false);
    const nothing = () => {};
    vi.stubGlobal("confirm", browser.confirm);
    vi.stubGlobal("navigator", { clipboard: { writeText: async (text: string) => void browser.copied.push(text) } });
    vi.stubGlobal("requestAnimationFrame", nothing);
    vi.stubGlobal("window", {
      confirm: browser.confirm, navigator: globalThis.navigator, addEventListener: nothing, removeEventListener: nothing, scrollTo: nothing,
      requestAnimationFrame: nothing, setTimeout, clearTimeout, matchMedia: () => ({ matches: false, addEventListener: nothing, removeEventListener: nothing }),
      location: { href: "https://radia.test/admin/agents", origin: "https://radia.test", pathname: "/admin/agents", search: "" }, history: { replaceState: nothing, pushState: nothing },
    });
  },
};

export async function openScreen(Page: unknown, search: Record<string, string> = {}) {
  const { view } = await openTree(Page, search);
  const buttons = (label: RegExp) => view.all((found) => found.type === "button" && label.test(labelOf(found)));
  const enabled = (label: RegExp) => buttons(label).filter(({ props }) => !props.disabled);
  const box = () => {
    const boxes = view.all((found) => found.type === "textarea");
    expect(boxes, "there should be one message box").toHaveLength(1);
    return boxes[0];
  };
  async function click(button: Found) {
    const { onClick, type = "submit" } = button.props;
    if (typeof onClick === "function") onClick(event());
    else if (type === "submit") {
      // A form's own button: its form is sent.
      const label = labelOf(button);
      const inside = (node: unknown): boolean =>
        Array.isArray(node) ? node.some(inside) : typeof node === "object" && node !== null && "props" in node && (((node as Found).type === "button" && labelOf(node as Found) === label) || inside((node as Found).props.children));
      const form = view.all((found) => found.type === "form" && inside(found.props.children))[0];
      if (typeof form?.props.onSubmit === "function") form.props.onSubmit(event());
      else if (typeof form?.props.action === "function") void form.props.action(new FormData());
    }
    await tick();
  }
  return {
    words: () => words(view.markup()),
    html: () => view.markup(),
    page: (): Node => parse(view.markup()),
    labels: (label: RegExp) => buttons(label).map(labelOf),
    box,
    async press(label: RegExp) {
      const found = enabled(label);
      expect(found.map(labelOf), `there should be one button like ${label}`).toHaveLength(1);
      await click(found[0]);
    },
    type(text: string) {
      const { onChange } = box().props;
      expect(onChange, "what's typed should be kept").toBeTypeOf("function");
      (onChange as (event: unknown) => void)(event({ target: { value: text }, currentTarget: { value: text } }));
    },
    canSend: () => enabled(SEND).length > 0,
    async send() {
      await this.press(SEND);
    },
    // Presses Delete, and gives how to go on and confirm it.
    async startDeleting(): Promise<() => Promise<void>> {
      const found = enabled(/delete/i);
      expect(found.length, "there should be a Delete button").toBeGreaterThan(0);
      await click(found[0]);
      if (browser.confirm.mock.calls.length > 0) {
        browser.confirm.mockReturnValue(true);
        return async () => click(enabled(/delete/i)[0]);
      }
      return async () => {
        const choices = enabled(/delete|yes|confirm/i);
        expect(choices.length, "there should be a way to confirm").toBeGreaterThan(0);
        await click(choices.at(-1)!);
      };
    },
  };
}

// Lets whatever was started go on as far as it can.
export async function tick() {
  for (let round = 0; round < 5; round += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}
export const finished = settle;

// The chat's address, answering as the test says: `say` sends an event, and
// `end` finishes. What the page asked is in `asked`.
export const address = {
  asked: [] as { url: string; method: string; body: unknown }[],
  streams: [] as ReadableStreamDefaultController<Uint8Array>[],
  reset() {
    address.asked = [];
    address.streams = [];
    vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit = {}) => {
      address.asked.push({ url: String(input), method: init.method ?? "GET", body: JSON.parse(String(init.body ?? "null")) });
      const body = new ReadableStream<Uint8Array>({ start: (controller) => void address.streams.push(controller) });
      return new Response(body, { status: 200, headers: { "content-type": "application/x-ndjson" } });
    });
  },
  async bytes(bytes: Uint8Array) {
    expect(address.streams.length, "the page should have asked").toBeGreaterThan(0);
    address.streams.at(-1)!.enqueue(bytes);
    await tick();
  },
  say: (...events: ChatEvent[]) => address.bytes(new TextEncoder().encode(events.map((one) => `${JSON.stringify(one)}\n`).join(""))),
  async end() {
    expect(address.streams.length, "the page should have asked").toBeGreaterThan(0);
    address.streams.at(-1)!.close();
    await tick();
  },
};

export const hrefs = (page: Node) => all(page, "a").map((link) => link.attributes.href ?? "");
export const linkTo = (page: Node, href: string) => all(page, "a").filter((link) => link.attributes.href === href).map(wordsOf);
