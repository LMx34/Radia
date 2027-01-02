import type { ComponentProps, ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { GITHUB_REPO } from "./pull-requests";

// What Claude writes, formatted. It can repeat other people's words, so it's
// never trusted: HTML stays plain text, no image is ever loaded (its address
// could carry something out), and only links to Radia's own repository work.
export function AgentText({ text }: { text: string }) {
  return (
    <div className="space-y-3 text-[15px] leading-relaxed break-words [&_li>p]:my-0">
      {/* Addresses are checked below, by the only part that uses one. */}
      <Markdown remarkPlugins={[remarkGfm]} urlTransform={(address) => address} components={PARTS}>
        {text}
      </Markdown>
    </div>
  );
}

function repositoryAddress(address: string | undefined): string | null {
  const url = address && URL.canParse(address) ? new URL(address) : null;
  if (!url || url.origin !== "https://github.com" || url.username || url.password) return null;
  return url.pathname === `/${GITHUB_REPO}` || url.pathname.startsWith(`/${GITHUB_REPO}/`) ? url.href : null;
}

type Part = { children?: ReactNode };
const heading = ({ children }: Part) => <h3 className="pt-1 text-base font-semibold">{children}</h3>;
const smallHeading = ({ children }: Part) => <h4 className="pt-1 text-[15px] font-semibold">{children}</h4>;

const PARTS: Components = {
  a({ href, children }: ComponentProps<"a">) {
    const address = repositoryAddress(href);
    if (!address) return <>{children}</>;
    return (
      <a href={address} target="_blank" rel="noreferrer" className="text-admin-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-admin-accent">
        {children}
      </a>
    );
  },
  img: ({ alt }: ComponentProps<"img">) => <>{alt}</>,
  h1: heading,
  h2: heading,
  h3: heading,
  h4: smallHeading,
  h5: smallHeading,
  h6: smallHeading,
  ul: ({ children }: Part) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children, start }: ComponentProps<"ol">) => <ol start={start} className="list-decimal space-y-1 pl-5">{children}</ol>,
  blockquote: ({ children }: Part) => <blockquote className="border-l-2 border-admin-axis pl-3 text-admin-text-2">{children}</blockquote>,
  hr: () => <hr className="border-admin-border" />,
  pre: ({ children }: Part) => (
    <pre className="overflow-x-auto rounded-md border border-admin-border bg-admin-canvas p-3 text-[13px] [&_code]:bg-transparent [&_code]:p-0">{children}</pre>
  ),
  code: ({ children }: Part) => <code className="rounded bg-admin-canvas px-1 py-0.5 font-mono text-[13px]">{children}</code>,
  table: ({ children }: Part) => (
    <div className="overflow-x-auto">
      <table className="text-left text-sm tabular-nums">{children}</table>
    </div>
  ),
  th: ({ children }: Part) => <th className="border-b border-admin-axis px-3 py-1.5 font-semibold first:pl-0">{children}</th>,
  td: ({ children }: Part) => <td className="border-b border-admin-border px-3 py-1.5 align-top first:pl-0">{children}</td>,
};
