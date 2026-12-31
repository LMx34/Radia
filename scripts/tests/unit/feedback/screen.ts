// Drawing the survey and following taps on it, with ../posts/hooks-kit.ts
// standing in for React's hooks (so a test file using this swaps "react" for
// it). Questions are found the way a screen reader names them, so the tests
// don't fix which tags are used. Anything missing fails on an expect().
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect } from "vitest";
import { event, render, settle, words } from "../posts/hooks-kit";

type Props = Record<string, unknown> & { children?: ReactNode };
export type Part = { type: string; props: Props; around: Part[] };

function partsOf(node: unknown, around: Part[] = []): Part[] {
  if (Array.isArray(node)) return node.flatMap((child) => partsOf(child, around));
  if (!isValidElement<Props>(node)) return [];
  if (typeof node.type !== "string") return partsOf(node.props.children, around); // a fragment
  const part: Part = { type: node.type, props: node.props, around };
  return [part, ...partsOf(node.props.children, [...around, part])];
}

// A part's words, without what's typed in its text boxes.
const wordsIn = (part: Part | undefined) =>
  words(renderToStaticMarkup(part?.props.children).replace(/<textarea[\s\S]*?<\/textarea>/g, " "));

function nameOf(part: Part, every: Part[]): string {
  const { "aria-label": label, "aria-labelledby": labelledBy, id } = part.props;
  if (typeof label === "string") return label;
  if (typeof labelledBy === "string") return labelledBy.split(/\s+/).map((one) => wordsIn(every.find((other) => other.props.id === one))).join(" ");
  if (part.type === "fieldset") return wordsIn(every.find((other) => other.type === "legend" && other.around.includes(part)));
  return wordsIn(every.find((other) => other.type === "label" && ((id && other.props.htmlFor === id) || part.around.includes(other))));
}

const isGroup = (part: Part) => part.type === "fieldset" || part.props.role === "group";
const isBox = (part: Part) => part.type === "textarea";

export function screen(root: ReactElement) {
  const view = render(root, renderToStaticMarkup);
  const parts = () => partsOf(view.tree());

  function one(what: string, test: (part: Part, every: Part[]) => boolean): Part {
    const every = parts();
    const found = every.filter((part) => test(part, every));
    expect(found, what).toHaveLength(1);
    return found[0]!;
  }

  const numbersIn = (question: string) => {
    const every = parts();
    const groups = every.filter((part) => isGroup(part) && nameOf(part, every) === question);
    expect(groups, `the numbers for "${question}"`).toHaveLength(1);
    return every.filter((part) => part.type === "button" && part.around.includes(groups[0]!) && /^\d+$/.test(wordsIn(part)));
  };
  const box = (question: string) => one(`the text box for "${question}"`, (part, every) => isBox(part) && nameOf(part, every) === question);
  const button = (label: string) => one(`the "${label}" button`, (part) => part.type === "button" && wordsIn(part) === label);

  // A tap on a button: its own onClick, and its form if it submits one.
  function tap(part: Part) {
    expect(Boolean(part.props.disabled), "the button is disabled").toBe(false);
    let prevented = false;
    const tapped = event({ preventDefault: () => (prevented = true) });
    const onClick = part.props.onClick as ((e: unknown) => unknown) | undefined;
    onClick?.(tapped);
    const form = part.around.findLast((outer) => outer.type === "form");
    if (!form || prevented || part.props.type === "button") return;
    const onSubmit = form.props.onSubmit as ((e: unknown) => unknown) | undefined;
    if (onSubmit) onSubmit(event());
    else if (typeof form.props.action === "function") (form.props.action as (data: FormData) => unknown)(new FormData());
  }

  const sheets = () => parts().filter((part) => "data-sheet" in part.props);

  return {
    words: () => words(view.markup()),
    button,
    has: (label: string) => parts().some((part) => part.type === "button" && wordsIn(part) === label),
    tap: (label: string) => tap(button(label)),
    // The questions on screen, in order.
    questions: () => {
      const every = parts();
      return every.filter((part) => isGroup(part) || isBox(part)).map((part) => nameOf(part, every));
    },
    numbers: (question: string) => numbersIn(question).map((part) => Number(wordsIn(part))),
    // The numbers chosen for a question. Every one says whether it is.
    chosen: (question: string) => {
      const numbers = numbersIn(question);
      expect(numbers.map((part) => String(part.props["aria-pressed"])).filter((pressed) => !["true", "false"].includes(pressed))).toEqual([]);
      return numbers.filter((part) => String(part.props["aria-pressed"]) === "true").map((part) => Number(wordsIn(part)));
    },
    choose: (question: string, rating: number) => {
      const found = numbersIn(question).filter((part) => wordsIn(part) === String(rating));
      expect(found, `${rating} for "${question}"`).toHaveLength(1);
      tap(found[0]!);
    },
    typed: (question: string) => box(question).props.value ?? "",
    // The browser's own limit on a text box, if it has one.
    limit: (question: string) => box(question).props.maxLength as number | undefined,
    type: (question: string, value: string) => {
      const { onChange } = box(question).props;
      expect(typeof onChange, `typing in "${question}"`).toBe("function");
      (onChange as (e: unknown) => void)(event({ target: { value }, currentTarget: { value } }));
    },
    // The titles of the slide-up sheets showing, and closing the one there is.
    sheets: () => sheets().map((part) => part.props["data-sheet"]),
    closeSheet: () => tap(one("the sheet's Close button", (part) => "data-sheet-close" in part.props)),
  };
}

// Waits for whatever a tap started (a save, say) to finish.
export async function finish() {
  for (let round = 0; round < 3; round += 1) await settle();
  for (let round = 0; round < 3; round += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}
