// What the agent is doing while it looks something up, in words. Pure.

const FIGURES: Record<string, string> = {
  overview: "the overview",
  retention: "the retention figures",
  mix: "the Midweek Mix figures",
  notifications: "the notification figures",
  performance: "the speed figures",
  golden_records: "the golden record figures",
  feedback_ratings: "the feedback ratings",
};

// `input` is what Claude wrote, so it may be anything.
export function lookingAt(tool: string, input: unknown): string {
  const given = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  switch (tool) {
    case "get_figures":
      return `Looking at ${FIGURES[String(given.section)] ?? "the figures"}…`;
    case "query_analytics":
      return "Working through the analytics…";
    case "search_pull_requests":
      return "Searching what has shipped…";
    case "read_pull_request":
      return Number.isInteger(given.number) ? `Reading pull request #${given.number}…` : "Reading a pull request…";
    case "read_report":
      return "Reading the weekly report…";
    case "save_plan":
      return "Saving the plan…";
    default:
      return "Looking something up…";
  }
}
