import { DataTable, type Column } from "./data-table";
import { describeCount, describeDecimal } from "./format";
import { describeMixDate, mixRates, type MixPromptFigures } from "./mix";
import { describePercent, orNothing } from "./numbers";
import { Panel } from "./ui";

const COLUMNS: Column<MixPromptFigures>[] = [
  { heading: "Date", value: (prompt) => describeMixDate(prompt.opensOn), className: "whitespace-nowrap" },
  { heading: "Prompt", value: (prompt) => <PromptName prompt={prompt} />, className: "max-w-80 text-left font-medium", namesRow: true },
  { heading: "Eligible", value: (prompt) => describeCount(prompt.eligible) },
  { heading: "Opened", value: (prompt) => orNothing(prompt.opened, describeCount) },
  { heading: "Answered", value: (prompt) => describeCount(prompt.answers) },
  { heading: "Submission", value: (prompt) => describePercent(mixRates(prompt).submission) },
  { heading: "Open rate", value: (prompt) => describePercent(mixRates(prompt).open) },
  { heading: "Completion", value: (prompt) => describePercent(mixRates(prompt).completion) },
  { heading: "Views", value: (prompt) => describeCount(prompt.views) },
  { heading: "Views per answer", value: (prompt) => describeDecimal(prompt.avgViewsPerAnswer) },
  { heading: "Average reach", value: (prompt) => describePercent(prompt.avgReachPercent === null ? null : Math.round(prompt.avgReachPercent)) },
  { heading: "Previews", value: (prompt) => orNothing(prompt.listens, describeCount) },
  { heading: "Comments", value: (prompt) => describeCount(prompt.comments) },
  { heading: "Commenters", value: (prompt) => describeCount(prompt.commenters) },
  { heading: "Openers who viewed", value: (prompt) => describePercent(mixRates(prompt).openersWhoViewed) },
  { heading: "Spotify opens", value: (prompt) => orNothing(prompt.spotifyOpens, describeCount) },
];

// The Midweek Mix page's table: every figure for each prompt, newest first.
export function MixPromptTable({ prompts }: { prompts: MixPromptFigures[] }) {
  return (
    <Panel
      className="mt-4"
      title="Per prompt"
      subtitle="Reach: the average share of each answerer’s friends and group-mates who viewed their answer. “–”: not recorded, or nothing to divide by."
    >
      <div className="overflow-x-auto">
        <DataTable columns={COLUMNS} rows={[...prompts].reverse()} rowKey={(prompt) => prompt.id} />
      </div>
    </Panel>
  );
}

// The prompt's words, tagged if its opens weren't recorded the whole time.
function PromptName({ prompt }: { prompt: MixPromptFigures }) {
  return (
    <>
      {prompt.prompt}
      {prompt.tracking !== "full" && (
        <span className="ml-2 inline-block rounded bg-admin-raised px-1.5 py-0.5 text-xs font-normal whitespace-nowrap text-admin-text-2">
          {prompt.tracking === "partial" ? "partly tracked" : "before tracking"}
        </span>
      )}
    </>
  );
}
