import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { requireAdmin } from "@/features/admin/access";
import { describeDay } from "@/features/admin/format";
import { loadOrNull } from "@/features/admin/load-or-null";
import { CARD, EmptyPanel, LoadFailed, LoadingBlock, PageHeader, RAISED_CARD } from "@/features/admin/ui";
import { KeepLooking } from "@/features/agents/reports/keep-looking";
import { ORIGIN_LABELS } from "@/features/agents/reports/labels";
import { loadReports, type ReportSummary } from "@/features/agents/reports/load";
import { latestReportable } from "@/features/agents/reports/when";
import { WriteButton } from "@/features/agents/reports/write-button";

// Radia Agents' weekly reports (admins only, checked here and in the layout).

// "Write it now" goes on after it has answered, for up to Vercel's limit.
export const maxDuration = 300;

export default function AgentsReportsPage() {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <ReportsContent />
    </Suspense>
  );
}

async function ReportsContent() {
  await requireAdmin();
  const reports = await loadOrNull(loadReports);
  await io(); // the clock is read below
  const { revealDate, ready } = latestReportable(requestTime());
  const latest = reports?.find((report) => report.revealDate === revealDate);
  return (
    <>
      <PageHeader title="Weekly reports" subtitle="Written every Monday from 1:30pm Brisbane time, for the reveal the day before." />
      {!reports ? (
        <LoadFailed what="the reports" />
      ) : (
        <>
          {ready && !latest && (
            <div className={`mb-4 flex flex-wrap items-center justify-between gap-3 ${CARD} p-4`}>
              <p className="text-sm">{`The report for the ${describeDay(revealDate)} reveal hasn’t been written.`}</p>
              <WriteButton again={false} />
            </div>
          )}
          {reports.length === 0 ? (
            <EmptyPanel>No reports yet.</EmptyPanel>
          ) : (
            <ul className="grid gap-3">
              {reports.map((report) => (
                <li key={report.revealDate}>
                  {report.status === "published" ? <PublishedReport report={report} /> : <UnfinishedReport report={report} canRetry={ready && report === latest && report.problem !== null} />}
                </li>
              ))}
            </ul>
          )}
          {latest?.status === "writing" && <KeepLooking />}
        </>
      )}
    </>
  );
}

// The time of the request, as the page is drawn per request.
const requestTime = () => Date.now();

const title = (revealDate: string) => `${describeDay(revealDate)} ${revealDate.slice(0, 4)}`;

function PublishedReport({ report: { revealDate, headline, origin } }: { report: ReportSummary }) {
  return (
    <Link
      href={`/admin/agents/reports/${revealDate}`}
      className={`block ${RAISED_CARD} p-4 transition hover:border-admin-axis focus-visible:outline-2 focus-visible:outline-admin-accent`}
    >
      <span className="block text-xs text-admin-text-2">{[title(revealDate), ORIGIN_LABELS[origin]].filter(Boolean).join(" · ")}</span>
      <span className="mt-1 block font-semibold break-words">{headline}</span>
    </Link>
  );
}

// Being written, stopped between tries, or failed.
function UnfinishedReport({ report: { revealDate, status, problem }, canRetry }: { report: ReportSummary; canRetry: boolean }) {
  const failed = status === "failed";
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 ${CARD} p-4`}>
      <div>
        <p className="text-xs text-admin-text-2">{title(revealDate)}</p>
        <p className="mt-1 font-semibold">{failed ? "This report couldn’t be written." : problem ? "This report is part-written." : "This report is being written."}</p>
        <p className="mt-0.5 text-sm text-admin-text-2">{problem ?? "It takes a few minutes, and shows here when it’s done."}</p>
      </div>
      {canRetry && <WriteButton again />}
    </div>
  );
}
