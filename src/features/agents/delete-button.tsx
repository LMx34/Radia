"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteChat, deletePlan } from "./actions";
import { BUTTON } from "./buttons";

// Deletes a chat you started or a plan you asked for, after asking once more.
export function DeleteButton({ what, id }: { what: "chat" | "plan"; id: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const remove = () =>
    startTransition(async () => {
      const result = await (what === "chat" ? deleteChat(id) : deletePlan(id)).catch(() => null);
      const problem = result ? result.error : `That ${what} couldn’t be deleted. Please try again.`;
      startTransition(() => {
        setError(problem ?? null);
        setAsking(false);
        if (!problem && what === "chat") router.replace("/admin/agents");
      });
    });

  return (
    <div className="flex flex-col items-start gap-1">
      {asking ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm">{what === "chat" ? "Delete this chat for everyone? Its plans are kept." : "Delete this plan for everyone?"}</p>
          <button type="button" onClick={() => setAsking(false)} disabled={pending} className={BUTTON}>
            Keep it
          </button>
          <button type="button" onClick={remove} disabled={pending} className={`${BUTTON} text-admin-down`}>
            {pending ? "Deleting…" : "Yes, delete"}
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setAsking(true)} className={`${BUTTON} text-admin-text-2`}>
          {`Delete ${what}`}
        </button>
      )}
      {error && <p role="alert" className="text-xs text-admin-down">{error}</p>}
    </div>
  );
}
