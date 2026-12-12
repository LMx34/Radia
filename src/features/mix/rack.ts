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
  createdAt: number;
  mine: boolean;
  viewed: boolean;
};

export type RackCd = { key: string; state: "mine" | "new" | "viewed"; answers: RackAnswer[] };

// Stub for /feature midweek-mix-view: replaced by the implementation.
export function buildRack(answers: RackAnswer[]): RackCd[] {
  void answers;
  return [];
}

// Stub for /feature midweek-mix-view: replaced by the implementation.
export function newCount(answers: RackAnswer[]): number {
  void answers;
  return undefined as unknown as number;
}

// Stub for /feature midweek-mix-view: replaced by the implementation.
export function rackCount(answers: RackAnswer[]): string {
  void answers;
  return undefined as unknown as string;
}

// Stub for /feature midweek-mix-view: replaced by the implementation.
export function stackNames(names: string[]): string {
  void names;
  return undefined as unknown as string;
}

// Stub for /feature midweek-mix-view: replaced by the implementation.
export function playLabel(newCount: number): string {
  void newCount;
  return undefined as unknown as string;
}

// Stub for /feature midweek-mix-view: replaced by the implementation.
export function playQueue(
  cds: RackCd[],
  choice: "new" | "all" | { cd: string },
): { queue: RackAnswer[]; start: number } {
  void cds;
  void choice;
  return undefined as unknown as { queue: RackAnswer[]; start: number };
}
