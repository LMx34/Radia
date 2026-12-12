// The rack of CDs in the Midweek Mix pop-out: the pure part. Answers for the
// same song share one CD; a CD is "mine" (it holds your answer), "new" (it
// holds someone else's answer you haven't viewed) or "viewed"; and the words
// and the play queue that go with them. Nothing here imports anything, so it
// can run anywhere.

export type RackAnswer = {
  id: string;
  userId: string;
  name: string;
  photo: string | null;
  trackId: string;
  title: string;
  artist: string;
  albumArt: string | null;
  explicit: boolean;
  createdAt: number; // milliseconds since 1970
  mine: boolean;
  viewed: boolean;
};

// `key` is the song's track ID.
export type RackCd = { key: string; state: "mine" | "new" | "viewed"; answers: RackAnswer[] };

// New means someone else's answer you haven't been shown. Your own never is.
const isNew = (answer: RackAnswer) => !answer.mine && !answer.viewed;

// Stacks matching songs onto one CD and puts the CDs in order: the one
// holding yours first, then those holding something new, then the rest, each
// group by the earliest answer on each CD. Within a CD, yours comes first,
// then earliest first.
export function buildRack(answers: RackAnswer[]): RackCd[] {
  const stacks = new Map<string, RackAnswer[]>();
  for (const answer of answers) {
    const stack = stacks.get(answer.trackId);
    if (stack) stack.push(answer);
    else stacks.set(answer.trackId, [answer]);
  }

  const rank = (cd: RackCd) => (cd.state === "mine" ? 0 : cd.state === "new" ? 1 : 2);
  const earliest = (cd: RackCd) => Math.min(...cd.answers.map((answer) => answer.createdAt));

  return [...stacks.entries()]
    .map(([key, stack]): RackCd => {
      const ordered = [...stack].sort((a, b) => Number(b.mine) - Number(a.mine) || a.createdAt - b.createdAt);
      const state = ordered.some((answer) => answer.mine) ? "mine" : ordered.some(isNew) ? "new" : "viewed";
      return { key, state, answers: ordered };
    })
    .sort((a, b) => rank(a) - rank(b) || earliest(a) - earliest(b));
}

// How many answers are new.
export function newCount(answers: RackAnswer[]): number {
  return answers.filter(isNew).length;
}

// The left of the rack's meta line: "8 answers · 4 new" ("1 answer"; the new
// part only when something is).
export function rackCount(answers: RackAnswer[]): string {
  const total = `${answers.length} ${answers.length === 1 ? "answer" : "answers"}`;
  const fresh = newCount(answers);
  return fresh > 0 ? `${total} · ${fresh} new` : total;
}

// The names under a CD, already in order: "Sam", "Sam & Riley",
// "Sam, Riley & 1 other", "Sam, Riley & 2 others".
export function stackNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  const others = names.length - 2;
  return `${names[0]}, ${names[1]} & ${others} ${others === 1 ? "other" : "others"}`;
}

// The button under the rack.
export function playLabel(newCount: number): string {
  if (newCount <= 0) return "Play all";
  return newCount === 1 ? "Play the new one" : `Play the ${newCount} new ones`;
}

// What the player plays, and where it starts:
// - "new": the new answers, in rack order;
// - "all": every answer in rack order;
// - { cd }: every answer in rack order, starting at that CD's first one.
export function playQueue(
  cds: RackCd[],
  choice: "new" | "all" | { cd: string },
): { queue: RackAnswer[]; start: number } {
  const every = cds.flatMap((cd) => cd.answers);
  if (choice === "new") return { queue: every.filter(isNew), start: 0 };
  if (choice === "all") return { queue: every, start: 0 };
  const first = cds.find((cd) => cd.key === choice.cd)?.answers[0];
  return { queue: every, start: Math.max(0, first ? every.indexOf(first) : 0) };
}

// Every answer in rack order, starting at one person's (by their user ID),
// even when it shares a CD with others; null if they have no answer here.
export function playQueueAt(cds: RackCd[], userId: string): { queue: RackAnswer[]; start: number } | null {
  const every = cds.flatMap((cd) => cd.answers);
  const start = every.findIndex((answer) => answer.userId === userId);
  return start < 0 ? null : { queue: every, start };
}
