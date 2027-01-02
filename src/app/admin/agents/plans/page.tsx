import { Suspense } from "react";
import Link from "next/link";
import { requireAdmin } from "@/features/admin/access";
import { loadOrNull } from "@/features/admin/load-or-null";
import { describeMixMoment } from "@/features/admin/mix-schedule";
import { EmptyPanel, LoadFailed, LoadingBlock, PageHeader, RAISED_CARD } from "@/features/admin/ui";
import { loadPlans, type Plan } from "@/features/agents/chats";
import { CopyButton } from "@/features/agents/copy-button";
import { DeleteButton } from "@/features/agents/delete-button";
import { AgentText } from "@/features/agents/markdown";

// Radia Agents' saved feature plans (admins only, checked here and in the layout).
export default function AgentsPlansPage() {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <PlansContent />
    </Suspense>
  );
}

async function PlansContent() {
  const user = await requireAdmin();
  const plans = await loadOrNull(loadPlans);
  return (
    <>
      <PageHeader title="Plans" subtitle="Feature plans saved from the chats. Copy one into Claude Code to build it." />
      {!plans ? (
        <LoadFailed what="the plans" />
      ) : plans.length === 0 ? (
        <EmptyPanel>No plans yet. In a chat, talk a feature through, then ask for the plan to be saved.</EmptyPanel>
      ) : (
        <ul className="grid gap-3">
          {plans.map((plan) => (
            <li key={plan.id}>
              <PlanCard plan={plan} mine={plan.askedBy === user.id} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function PlanCard({ plan: { id, title, plan, chatId, askedByName, updatedAt }, mine }: { plan: Plan; mine: boolean }) {
  return (
    <details className={`group ${RAISED_CARD}`}>
      <summary className="flex cursor-pointer list-none items-start gap-2 rounded-lg p-4 focus-visible:outline-2 focus-visible:outline-admin-accent [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="text-admin-text-2 transition group-open:rotate-90">▸</span>
        <span className="min-w-0">
          <span className="block font-semibold break-words">{title}</span>
          <span className="mt-0.5 block text-xs text-admin-text-2">{`Asked for by ${askedByName ?? "Someone"} · ${describeMixMoment(updatedAt)}`}</span>
        </span>
      </summary>
      <div className="border-t border-admin-border p-4">
        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <CopyButton plan={plan} />
          {mine && <DeleteButton what="plan" id={id} />}
          {chatId ? (
            <Link href={`/admin/agents?chat=${chatId}`} className="flex min-h-10 items-center text-sm font-medium text-admin-accent hover:underline focus-visible:outline-2 focus-visible:outline-admin-accent">
              Open its chat
            </Link>
          ) : (
            <p className="text-sm text-admin-text-2">Its chat has been deleted.</p>
          )}
        </div>
        <AgentText text={plan} />
      </div>
    </details>
  );
}
