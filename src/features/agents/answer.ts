import "server-only";

export type ChatEvent =
  | { type: "chat"; id: string }
  | { type: "text"; text: string }
  | { type: "looking"; what: string }
  | { type: "done"; cents: number }
  | { type: "problem"; message: string; canRetry: boolean };

// Stub for /feature radia-agents-chat: replaced by the implementation.
export async function answerQuestion(input: {
  chatId: string | null;
  question: string | null;
  askedBy: string;
  send: (event: ChatEvent) => void;
}): Promise<void> {
  void input;
}
