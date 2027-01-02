import type { ContentBlock, ContentBlockParam, MessageParam } from "@anthropic-ai/sdk/resources/messages";
import { storable } from "./text";

// A chat's messages, in Claude's own format, as they're sent and kept. Pure.

// The same value with each object's keys in the order Postgres keeps them
// (jsonb: shortest first, then by their bytes). Messages are put in this order
// before they're first sent, so what's read back later is the same to the
// byte and Claude's prompt cache still matches. Every text in it is made
// storable too: Postgres refuses a null character, and would log what's round it.
export function canonical<T>(value: T): T {
  if (typeof value === "string") return storable(value) as T;
  if (Array.isArray(value)) return value.map(canonical) as T;
  if (typeof value !== "object" || value === null) return value;
  const bytes = (key: string) => Buffer.from(key, "utf8");
  const entries = Object.entries(value).filter(([, held]) => held !== undefined);
  entries.sort(([one], [other]) => bytes(one).length - bytes(other).length || Buffer.compare(bytes(one), bytes(other)));
  return Object.fromEntries(entries.map(([key, held]) => [storable(key), canonical(held)])) as T;
}

// An attempt that was paid for but gave nothing to keep (cut off, say) is
// saved as an empty message, for its cost. Claude is never sent one.
export const isEmpty = ({ content }: MessageParam) => content.length === 0;

const blocksOf = ({ content }: MessageParam): ContentBlockParam[] => (typeof content === "string" ? [{ type: "text", text: content }] : content);

// A question: when it was asked and, for a chat's first one, the weekly report
// it's about, for Claude. Then the words themselves.
export function questionContent(question: string, now: number, reportDate?: string): ContentBlockParam[] {
  const about = reportDate ? ` It's about the weekly report for the reveal on ${reportDate}: use read_report to see it.` : "";
  return [
    { type: "text", text: `[Asked on ${BRISBANE.format(now)}, Brisbane time.${about}]` },
    { type: "text", text: question },
  ];
}
const BRISBANE = new Intl.DateTimeFormat("en-AU", {
  timeZone: "Australia/Brisbane", weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit",
});

// Messages from the app are either a question or what look-ups found.
export const isQuestion = (message: MessageParam) => message.role === "user" && blocksOf(message).every((block) => block.type !== "tool_result");

// A question's own words, without when it was asked.
export function questionText(message: MessageParam): string {
  const last = blocksOf(message).at(-1);
  return last?.type === "text" ? last.text : "";
}

export const textOf = (content: readonly (ContentBlock | ContentBlockParam)[]) =>
  content.flatMap((block) => (block.type === "text" && block.text.trim() ? [block.text] : [])).join("\n\n");

// Whether it ends the answer, rather than asking to look something up.
export const isAnswer = (message: MessageParam) => message.role === "assistant" && blocksOf(message).every((block) => block.type !== "tool_use");

export const answerBlocks = blocksOf;

// The most tokens these could be: a token is never less than a byte.
export const mostTokens = (...parts: unknown[]) => parts.reduce<number>((sum, part) => sum + Buffer.byteLength(JSON.stringify(part), "utf8"), 0);

// About how many they are. English is nearer 4 characters to a token, but
// tables of figures are denser.
export const roughTokens = (messages: readonly MessageParam[]) =>
  Math.ceil(messages.flatMap(blocksOf).reduce((sum, block) => sum + lengthOf(block), 0) / 3);
const lengthOf = (block: ContentBlockParam) => (block.type === "text" ? block.text.length : JSON.stringify(block).length);

// A chat's title: its first question, on one line, cut to `most` characters
// and never through the middle of an emoji.
export function titleOf(question: string, most: number): string {
  const line = question.trim().replace(/\s+/g, " ");
  if (line.length <= most) return line;
  return `${line.slice(0, most - 1).replace(/[\uD800-\uDBFF]$/, "").trimEnd()}…`;
}
