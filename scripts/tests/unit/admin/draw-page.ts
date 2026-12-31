// Draws one of the admin centre's pages, as its address would, and reads it as a tree.
import { createElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { parse, type Node } from "./outline";

export async function drawPage(Page: unknown, search: Record<string, string | string[]> = {}): Promise<Node> {
  const stream = await renderToReadableStream(createElement(Page as never, { searchParams: Promise.resolve(search) } as never), {
    onError: () => {},
    // Large enough that nothing is sent separately, whatever the page's size.
    progressiveChunkSize: Number.MAX_SAFE_INTEGER,
  });
  await stream.allReady;
  return parse(await new Response(stream).text());
}

type LinkProps = { href: string; children?: ReactNode; scroll?: boolean; prefetch?: boolean };

// Stands in for "next/link": a plain link, saying whether it keeps your place on the page.
export function Link({ href, children, scroll = true, prefetch, ...rest }: LinkProps) {
  void prefetch;
  return createElement("a", { href, "data-scroll": String(scroll), ...rest }, children);
}

// Stands in for "next/navigation" on the pages (none of them redirect by themselves).
export const navigation = {
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} }),
  usePathname: () => "/admin",
  useSearchParams: () => new URLSearchParams(),
  redirect: (url: string) => {
    throw new Error(`Redirected to ${url}`);
  },
  notFound: () => {
    throw new Error("notFound");
  },
};
