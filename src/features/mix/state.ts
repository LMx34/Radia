// Whether the Midweek Mix is open: from the current prompt's opens_at until
// its closes_at (for real prompts, Tuesday 00:00 to Thursday 23:59:59
// Brisbane time, worked out by the database). It follows the prompt's own
// times, so a test prompt (npm run mix:test-prompt) is open on any day.
// Closed covers everything else: no prompt yet, a prompt without times, one
// that hasn't opened, and one that has closed.
export type MixState = "open" | "closed";

export function mixState(
  prompt: { opens_at: string | null; closes_at: string | null } | null,
  now: number, // milliseconds since 1970
): MixState {
  if (!prompt?.opens_at || !prompt.closes_at) return "closed";
  const opens = Date.parse(prompt.opens_at);
  const closes = Date.parse(prompt.closes_at);
  return opens <= now && now < closes ? "open" : "closed";
}
