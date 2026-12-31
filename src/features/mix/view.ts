import { mixState } from "./state";

// Which view the Midweek Mix pop-out shows under the pinned prompt:
// - "empty": no prompt has opened yet;
// - "answered": you've answered (open or closed): your song, and your caption
//   to edit;
// - "answer": it's open and you haven't answered: the rack, with a blank CD
//   first that opens the song search;
// - "missed": it has closed and you didn't answer.
export type MixView = "empty" | "answer" | "answered" | "missed";

export function mixView(
  prompt: { opens_at: string | null; closes_at: string | null } | null,
  answered: boolean,
  now: number, // milliseconds since 1970
): MixView {
  if (!prompt) return "empty";
  if (answered) return "answered";
  return mixState(prompt, now) === "open" ? "answer" : "missed";
}
