import { Suspense } from "react";
import { AGENT_MONTHLY_LIMIT_USD, AGENT_REPORT_RESERVE_USD } from "@/config";
import { requireAdmin } from "@/features/admin/access";
import { DataTable, type Column } from "@/features/admin/data-table";
import { describeCount, describeRevealDay } from "@/features/admin/format";
import { loadOrNull } from "@/features/admin/load-or-null";
import { describeMixMoment } from "@/features/admin/mix-schedule";
import { KpiCard, LoadFailed, LoadingBlock, Meter, PageHeader, Panel } from "@/features/admin/ui";
import { loadHistory, loadSpending, type History, type Spending } from "@/features/agents/data";
import { pullRequestUrl } from "@/features/agents/pull-requests";
import { SyncButton } from "@/features/agents/sync-button";

// The admin centre's Radia Agents page (admins only, checked here and in the
// layout). For now it's what the agent will stand on: this month's spending
// and the pull request history. The plan is docs/specs/radia-agents.md.
export default function AdminAgentsPage() {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <AgentsContent />
    </Suspense>
  );
}

async function AgentsContent() {
  await requireAdmin();
  const [spending, history] = await Promise.all([loadOrNull(loadSpending), loadOrNull(loadHistory)]);
  return (
    <>
      <PageHeader title="Radia Agents" subtitle="What the agent costs, and the pull requests it knows about. Chat, reports and plans are on their way." />
      {spending ? <SpendingCards spending={spending} /> : <LoadFailed what="the spending" />}
      <div className="mt-4">
        <Panel title="Pull request history" subtitle={history && describeSync(history)} action={<SyncButton />}>
          {history ? <PullRequests history={history} /> : <LoadFailed what="the pull requests" />}
        </Panel>
      </div>
    </>
  );
}

const dollars = (amount: number) => `$${amount.toFixed(2)}`;

function SpendingCards({ spending: { chat, report } }: { spending: Spending }) {
  const total = chat + report;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <KpiCard
        label="Spent this month"
        value={dollars(total)}
        unit={`of ${dollars(AGENT_MONTHLY_LIMIT_USD)}`}
        detail="US dollars. Starts again on the 1st, Brisbane time."
      >
        <Meter percent={(total / AGENT_MONTHLY_LIMIT_USD) * 100} label="This month’s spending, as a share of the limit" />
      </KpiCard>
      <KpiCard
        label="Chat"
        value={dollars(chat)}
        detail={`Can use up to ${dollars(AGENT_MONTHLY_LIMIT_USD - AGENT_REPORT_RESERVE_USD)} a month`}
      />
      <KpiCard label="Weekly reports" value={dollars(report)} detail={`${dollars(AGENT_REPORT_RESERVE_USD)} a month is kept for these`} />
    </div>
  );
}

function describeSync({ lastSyncedAt, failedSince }: History): string {
  const synced = lastSyncedAt ? `Last synced ${describeMixMoment(lastSyncedAt)}, Brisbane time.` : "Not synced yet.";
  return failedSince ? `The latest sync failed. ${synced}` : synced;
}

type PullRow = History["latest"][number];
const day = (iso: string) => describeRevealDay(Date.parse(iso));
const COLUMNS: readonly Column<PullRow>[] = [
  {
    heading: "Pull request",
    namesRow: true,
    className: "text-left font-medium",
    value: ({ number, title }) => (
      <a
        href={pullRequestUrl(number)}
        target="_blank"
        rel="noreferrer"
        className="text-admin-accent hover:underline focus-visible:outline-2 focus-visible:outline-admin-accent"
      >
        {`#${number} ${title}`}
      </a>
    ),
  },
  { heading: "By", value: ({ author }) => author },
  { heading: "State", value: ({ state }) => (state === "merged" ? "Merged" : "Open") },
  { heading: "Opened", className: "whitespace-nowrap", value: ({ openedAt }) => day(openedAt) },
  { heading: "Merged", className: "whitespace-nowrap", value: ({ mergedAt }) => (mergedAt ? day(mergedAt) : "–") },
];

function PullRequests({ history: { merged, open, latest } }: { history: History }) {
  if (latest.length === 0) return <p className="text-sm text-admin-text-2">No pull requests here yet. They’ll appear after the first sync.</p>;
  return (
    <>
      <p className="mb-3 text-sm">{`${describeCount(merged)} merged · ${describeCount(open)} open. The latest ${latest.length}:`}</p>
      <div className="overflow-x-auto">
        <DataTable columns={COLUMNS} rows={latest} rowKey={(pull) => String(pull.number)} />
      </div>
    </>
  );
}
