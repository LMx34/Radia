"use client";

import { useRouter } from "next/navigation";
import { FIELD } from "./ui";

// The Midweek Mix page's slicer: "All prompts", or one prompt, kept in the
// address (?prompt=<id>) so a view can be shared. It sets everything below it.
export function MixPromptFilter({
  options,
  current,
}: {
  options: { id: string; label: string }[]; // newest first
  current: string; // a prompt's id, or "all"
}) {
  const router = useRouter();
  return (
    <label className="flex items-center gap-2 text-sm text-admin-text-2">
      <span>Prompt</span>
      <select
        value={current}
        onChange={(event) => {
          const value = event.target.value;
          router.push(value === "all" ? "/admin/mix" : `/admin/mix?prompt=${encodeURIComponent(value)}`, { scroll: false });
        }}
        className={`${FIELD} w-auto max-w-[min(32rem,80vw)] cursor-pointer`}
      >
        <option value="all">All prompts</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
