import type { RackAnswer } from "./rack";

export type RackComment = {
  id: string;
  answerId: string;
  authorId: string;
  name: string | null;
  photo: string | null;
  body: string;
  postedAt: number;
};

export type LoadedRack =
  | { status: "error" }
  | {
      status: "ready";
      answers: RackAnswer[];
      comments: RackComment[];
      you: { id: string; name: string; photo: string | null };
      now: number;
    };

// Stub for /feature midweek-mix-view: replaced by the implementation.
export async function loadRack(promptId: string): Promise<LoadedRack> {
  void promptId;
  return undefined as unknown as LoadedRack;
}
