import { Suspense } from "react";
import { requireAdmin } from "@/features/admin/access";
import { loadFeedback } from "@/features/admin/data";
import { describeAverage, describeSentAt, type Feedback, type FeedbackResponse } from "@/features/admin/feedback";
import { describeCount } from "@/features/admin/format";
import { loadOrNull } from "@/features/admin/load-or-null";
import { NOTHING } from "@/features/admin/numbers";
import { CARD_GRID, EmptyPanel, KpiCard, LoadFailed, LoadingBlock, PageHeader, Panel } from "@/features/admin/ui";
import { RATING_QUESTIONS, TEXT_QUESTIONS } from "@/features/feedback/rules";

// The admin centre's Feedback page: what people said in the "Leave feedback"
// survey, with who sent it and when (admins only, checked here and in the
// layout).
export default function AdminFeedbackPage() {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <FeedbackContent />
    </Suspense>
  );
}

async function FeedbackContent() {
  await requireAdmin();
  const feedback = await loadOrNull(loadFeedback);
  return (
    <>
      <PageHeader title="Feedback" subtitle="What people said in the “Leave feedback” survey. Every question is optional." />
      {feedback ? <Figures feedback={feedback} /> : <LoadFailed what="the feedback" />}
    </>
  );
}

const CARD_LABELS = { enjoyment: "Enjoying Radia", ease: "Easy to use", recommend: "Likely to invite a friend" };

function Figures({ feedback }: { feedback: Feedback }) {
  return (
    <>
      <div className={CARD_GRID}>
        <KpiCard label="Responses" value={describeCount(feedback.responses)} detail="Counting each time someone sent the survey" />
        {RATING_QUESTIONS.map(({ key, to }) => (
          <KpiCard
            key={key}
            label={CARD_LABELS[key]}
            value={describeAverage(feedback[key].average)}
            unit={`out of ${to}`}
            detail={`Average of ${describeCount(feedback[key].count)} ${feedback[key].count === 1 ? "answer" : "answers"}`}
          />
        ))}
      </div>
      <div className="mt-4">
        {feedback.latest.length === 0 ? (
          <EmptyPanel>No feedback yet</EmptyPanel>
        ) : (
          <Panel title="What people said" subtitle="Newest first, up to the latest 500. Times are in Brisbane.">
            <ul>
              {feedback.latest.map((response) => (
                <Response key={response.id} response={response} />
              ))}
            </ul>
          </Panel>
        )}
      </div>
    </>
  );
}

function Response({ response }: { response: FeedbackResponse }) {
  return (
    <li className="border-t border-admin-border py-4 first:border-t-0 first:pt-1 last:pb-1">
      <p className="flex flex-wrap items-baseline gap-x-3">
        <span className="font-semibold break-words">{response.name}</span>{" "}
        <time dateTime={response.sentAt} className="text-xs text-admin-text-2">
          {describeSentAt(response.sentAt)}
        </time>
      </p>
      <dl className="mt-3 grid gap-x-8 gap-y-3 text-sm md:grid-cols-6">
        {RATING_QUESTIONS.map(({ key, question, to }) => (
          <div key={key} className="md:col-span-2">
            <dt className="text-xs text-admin-text-2">{question}</dt>{" "}
            <dd className="mt-0.5 font-semibold tabular-nums">{response[key] === null ? NOTHING : `${response[key]} out of ${to}`}</dd>
          </div>
        ))}
        {TEXT_QUESTIONS.map(({ key, question }) => (
          <div key={key} className="min-w-0 md:col-span-3">
            <dt className="text-xs text-admin-text-2">{question}</dt>{" "}
            <dd className="mt-0.5 break-words whitespace-pre-line">{response[key] ?? NOTHING}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}
