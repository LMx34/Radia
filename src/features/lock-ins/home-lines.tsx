import Link from "next/link";
import { getCurrentUser } from "@/features/auth/current-user";
import { colourOf } from "@/features/people/groups";
import { createClient } from "@/lib/supabase/server";
import { getLockIns } from "./status";

// On Home, under the stereo: a line for each of your groups, such as "Uni
// Crew: 7/12 locked in", with the group's name in its colour. Each opens the
// group's page. Nothing shows for someone with no groups, or if anything
// goes wrong.
export async function HomeLockIns() {
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();
  const [lockIns, { data: groups, error }] = await Promise.all([
    getLockIns(),
    supabase.from("groups").select("id, name, colour").order("name"),
  ]);
  if (error) console.error("Loading your groups failed:", error.code, error.message);
  if (!lockIns || !groups) return null;

  const lines = groups.flatMap((group) => {
    const status = lockIns.get(group.id);
    return status ? [{ ...group, ...status }] : [];
  });
  if (lines.length === 0) return null;

  return (
    // Full width, so a long group name is cut off with "…" instead of
    // pushing the page sideways.
    <ul aria-label="Who’s locked in" className="flex w-full flex-col items-center gap-1 text-sm">
      {lines.map((group) => (
        <li key={group.id} className="max-w-full">
          <Link
            href={`/groups/${group.id}`}
            data-home-lock-ins={group.name}
            className="block truncate hover:underline"
          >
            <span className="font-semibold" style={{ color: colourOf(group.colour) }}>
              {group.name}
            </span>
            <span className="text-mist">
              : {group.lockedIn.size}/{group.members} locked in
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
