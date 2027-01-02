// What happened in a chat test, in order: each call to the pretend database,
// each request to the pretend Claude and each event sent to the page.
import type { ChatEvent } from "@/features/agents/answer";
import type { Request } from "./pretend-claude";

export type Moment =
  | { what: "database"; name: string; args: Record<string, unknown> }
  | { what: "claude"; request: Request }
  | { what: "event"; event: ChatEvent };

export const timeline: Moment[] = [];
