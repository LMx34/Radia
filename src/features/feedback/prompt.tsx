import { FeedbackButton } from "./button";
import { hasSentFeedback } from "./sent";

// The "Leave feedback" button on Home and the Feed, until you've sent some.
// After that it's only in Settings.
export async function FeedbackPrompt() {
  return (await hasSentFeedback()) ? null : <FeedbackButton look="prompt" />;
}
