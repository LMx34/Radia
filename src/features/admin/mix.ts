// Stub for /feature mix-metrics: replaced by the implementation.
export type MixPromptFigures = {
  id: string;
  opensOn: string;
  prompt: string;
  opensAt: string;
  closesAt: string;
  tracking: "full" | "partial" | "none";
  eligible: number;
  answers: number;
  opened: number | null;
  viewersWhoOpened: number | null;
  views: number;
  listens: number | null;
  comments: number;
  commenters: number;
  spotifyOpens: number | null;
  answersByDay: [number, number, number];
  answersFinal6h: number;
  avgViewsPerAnswer: number | null;
  avgReachPercent: number | null;
};

// Stub for /feature mix-metrics: replaced by the implementation.
export function parseMixPromptFilter(value: string | string[] | undefined, promptIds: readonly string[]): "all" | string {
  void value;
  void promptIds;
  return "";
}

// Stub for /feature mix-metrics: replaced by the implementation.
export function mixRates(prompt: MixPromptFigures): {
  submission: number | null;
  open: number | null;
  completion: number | null;
  openersWhoViewed: number | null;
} {
  void prompt;
  return undefined as never;
}

// Stub for /feature mix-metrics: replaced by the implementation.
export function cumulativeTimeline(
  hours: readonly { hour: string; opens: number; answers: number }[],
): { hour: string; opened: number; answered: number; openedNotAnswered: number }[] {
  void hours;
  return [];
}

// Stub for /feature mix-metrics: replaced by the implementation.
export function describeMixPrompt(prompt: { opensOn: string; prompt: string }): string {
  void prompt;
  return "";
}
