// Stand-ins for the browser-only parts around likes and comments, for the
// tests in this folder: Next's link and image, the slide-up sheet and the
// "Are you sure?" sheet. They're drawn plainly, and taps on them do what the
// real ones do. (React itself may be ../posts/hooks-kit.ts's version here.)
import { createContext, createElement, useContext, type ReactNode } from "react";

type LinkProps = { href: string; children?: ReactNode; prefetch?: unknown; scroll?: unknown } & Record<string, unknown>;
export function Link({ href, children, prefetch, scroll, ...rest }: LinkProps) {
  void prefetch;
  void scroll;
  return createElement("a", { href, ...rest }, children);
}

// A picture with everything it was given (the settings an <img> doesn't have
// are written as data-…).
type PictureProps = { src: string; alt: string; fill?: boolean; preload?: boolean; unoptimized?: boolean } & Record<string, unknown>;
export function Picture({ fill, preload, unoptimized, ...rest }: PictureProps) {
  const flags = { "data-fill": fill || undefined, "data-preload": preload || undefined, "data-unoptimized": unoptimized || undefined };
  return createElement("img", { ...rest, ...flags });
}

export const navigation = {
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} }),
  usePathname: () => "/feed",
  useSearchParams: () => new URLSearchParams(),
  redirect: (url: string) => {
    throw new Error(`Redirected to ${url}`);
  },
  notFound: () => {
    throw new Error("notFound");
  },
};

const CloseSheet = createContext<() => void>(() => {});

type SheetProps = {
  title: string;
  onClose: () => void;
  children?: ReactNode;
  footer?: ReactNode;
  tall?: boolean;
  focusOnOpen?: string;
};
export const bottomSheet = {
  useCloseSheet: () => useContext(CloseSheet),
  BottomSheet: function BottomSheet({ title, onClose, children, footer, tall, focusOnOpen }: SheetProps) {
    return createElement(
      "section",
      { "data-sheet": title, "data-tall": tall ? "" : undefined, "data-focus-on-open": focusOnOpen },
      createElement("h2", null, title),
      createElement("button", { type: "button", "data-sheet-close": "", onClick: onClose }, "Close"),
      createElement(CloseSheet.Provider, { value: onClose }, createElement("div", null, children), createElement("footer", null, footer)),
    );
  },
};

type ConfirmProps = { title: string; message?: string; confirmLabel: string; onConfirm: () => unknown; onClose: () => void };
export const confirmSheet = {
  ConfirmSheet: function ConfirmSheet({ title, message, confirmLabel, onConfirm, onClose }: ConfirmProps) {
    const goAhead = () => {
      void onConfirm();
      onClose();
    };
    return createElement(
      "section",
      { "data-confirm-sheet": title },
      createElement("h2", null, title),
      message ? createElement("p", null, message) : null,
      createElement("button", { type: "button", "data-confirm": "", onClick: goAhead }, confirmLabel),
      createElement("button", { type: "button", "data-dismiss": "", onClick: onClose }, "Cancel"),
    );
  },
};
