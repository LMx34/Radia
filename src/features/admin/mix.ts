// The admin centre's Midweek Mix page (src/app/admin/mix/page.tsx): its
// figures per prompt, and the pure workings the page uses. No server code, so
// it can be tested on its own.

// One opened prompt's figures, from admin_mix_prompts(). `opened`,
// `viewersWhoOpened`, `listens` and `spotifyOpens` are null for a prompt that
// closed before their tracking began ("none").
export type MixPromptFigures = {
  id: string;
  opensOn: string; // its Tuesday, "2026-12-15"
  prompt: string;
  opensAt: string; // ISO
  closesAt: string; // ISO
  tracking: "full" | "partial" | "none";
  eligible: number; // accounts when it closed (so far, while open)
  answers: number;
  opened: number | null; // people with an open or an answer
  viewersWhoOpened: number | null; // openers who viewed someone else's answer
  views: number; // views of answers, not counting your own
  listens: number | null; // previews heard, one per person per answer
  comments: number;
  commenters: number;
  spotifyOpens: number | null;
  answersByDay: [number, number, number, number]; // Tue, Wed, Thu, Fri (0 for prompts that closed on a Thursday)
  answersFinal6h: number;
  avgViewsPerAnswer: number | null;
  avgReachPercent: number | null;
};

// The ?prompt= in the address: a known prompt's id, or "all" for anything
// else (missing, unknown, or given more than once).
export function parseMixPromptFilter(value: string | string[] | undefined, promptIds: readonly string[]): "all" | string {
  if (typeof value !== "string") return "all";
  return promptIds.includes(value) ? value : "all";
}

// A whole-number percentage, or null when there's nothing to divide by or
// the count wasn't recorded.
function percent(part: number | null, whole: number | null): number | null {
  if (part === null || whole === null || whole <= 0) return null;
  return Math.round((part / whole) * 100);
}

export function mixRates(prompt: MixPromptFigures): {
  submission: number | null;
  open: number | null;
  completion: number | null;
  openersWhoViewed: number | null;
} {
  return {
    submission: percent(prompt.answers, prompt.eligible),
    open: percent(prompt.opened, prompt.eligible),
    completion: percent(prompt.answers, prompt.opened),
    openersWhoViewed: percent(prompt.viewersWhoOpened, prompt.opened),
  };
}

// The hourly first opens and answers as running totals: how many had opened
// and answered by the end of each hour, and the gap (opened but not answered).
export function cumulativeTimeline(
  hours: readonly { hour: string; opens: number; answers: number }[],
): { hour: string; opened: number; answered: number; openedNotAnswered: number }[] {
  let opened = 0;
  let answered = 0;
  return hours.map((row) => {
    opened += row.opens;
    answered += row.answers;
    return { hour: row.hour, opened, answered, openedNotAnswered: opened - answered };
  });
}

const PROMPT_LABEL_LENGTH = 60;

// A date ("2026-12-15") as "Tue 15 Dec".
export function describeMixDate(opensOn: string): string {
  const date = new Date(`${opensOn}T00:00:00Z`);
  const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(date);
  const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(date);
  return `${weekday} ${day}`;
}

// The dropdown's label: "Tue 15 Dec · A song for a long drive", the prompt
// cut to 60 characters with "…".
export function describeMixPrompt(prompt: { opensOn: string; prompt: string }): string {
  const words =
    prompt.prompt.length > PROMPT_LABEL_LENGTH ? `${prompt.prompt.slice(0, PROMPT_LABEL_LENGTH - 1).trimEnd()}…` : prompt.prompt;
  return `${describeMixDate(prompt.opensOn)} · ${words}`;
}
