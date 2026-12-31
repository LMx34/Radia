import "server-only";
import type { Feedback } from "../feedback";

// Stub for /feature user-feedback: replaced by the implementation.
export async function loadFeedback(): Promise<Feedback> {
  return undefined as unknown as Feedback;
}
