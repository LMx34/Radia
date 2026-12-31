import type { AnswerDetails } from "./load-rack";
import type { RackAnswer } from "./rack";

// Tapping through the Midweek Mix's player, like stories: the right half goes
// on, the left half goes back.

// Which half of the player (the box starting at `left`, `width` wide) a tap
// at `x` landed on. The middle counts as the right half.
export function tapSide(x: number, left: number, width: number): "back" | "next" {
  return x - left >= width / 2 ? "next" : "back";
}

// Where a tap leads from answer `index` of `length`: another answer, or
// "rack" after the last one. Going back from the first stays on it.
export function stepFrom(index: number, length: number, side: "back" | "next"): number | "rack" {
  if (side === "back") return Math.max(0, index - 1);
  return index + 1 >= length ? "rack" : index + 1;
}

// What the stories play for an answer.
export function sourcesFor(answer: RackAnswer | undefined, details: Record<string, AnswerDetails>): string[] {
  return answer ? (details[answer.id]?.previewSources ?? []) : [];
}
