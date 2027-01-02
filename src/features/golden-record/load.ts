import "server-only";
import type { Post } from "@/features/posts/card";
import { loadPeople } from "@/features/reactions/load-people";
import { toAuthor, toPerson } from "@/features/reactions/rows";
import { callRpc, listGoldenRecords, logError, orElse } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";
import { canChangeGoldenRecord, hasGoldenRecords } from "./rules";

// Everyone's golden records on each pick, keyed by pick ID. The database
// counts them (golden_record_counts) for revealed picks you can see, as
// numbers only, never who. If they can't be loaded, the map is empty and
// posts and covers simply show no number.
export async function getGoldenRecordCounts(pickIds: string[]): Promise<Map<string, number>> {
  if (pickIds.length === 0) return new Map();
  // The database takes at most 200 at a time: nearly four years of weekly
  // picks. Any past that show no number (and a note in the log).
  const MAX = 200;
  if (pickIds.length > MAX) console.warn(`Golden records: only the first ${MAX} of ${pickIds.length} picks`);
  try {
    const rows = await callRpc(await createClient(), "golden_record_counts", { pick_ids: pickIds.slice(0, MAX) });
    return new Map((rows ?? []).map((row) => [row.pick_id, row.golden_records]));
  } catch (error) {
    logError(error, "Loading golden record counts failed:");
    return new Map();
  }
}

// One week's golden records, for the Feed and a post's own page: each of
// these posts' (see `golden` on Post), and the post you gave yours to, if any
// (it may not be one of them). Null, asking for nothing, for a week from
// before there were any. Null too if who gave them couldn't be loaded, as
// guessing would hide your own choice: the posts then show nothing about golden
// records until the next load.
export async function getGoldenWeek({
  revealAt,
  latestReveal,
  pickIds,
  viewerId,
}: {
  revealAt: number;
  latestReveal: number;
  pickIds: string[];
  viewerId: string;
}): Promise<{ current: { pickId: string; author: string } | null; posts: Map<string, NonNullable<Post["golden"]>> } | null> {
  if (!hasGoldenRecords(revealAt)) return null;
  const db = await createClient();
  const [rows, counts] = await Promise.all([
    listGoldenRecords(db, new Date(revealAt)).catch(orElse(null)),
    getGoldenRecordCounts(pickIds),
  ]);
  if (!rows) return null;
  const given = rows.filter((row) => pickIds.includes(row.pick_id));
  const people = await loadPeople(db, given.map((row) => row.user_id));
  const yours = rows.find((row) => row.user_id === viewerId);
  const canChange = canChangeGoldenRecord(revealAt, latestReveal);
  return {
    current: yours ? { pickId: yours.pick_id, author: toAuthor(yours.pick?.author ?? null).name } : null,
    posts: new Map(
      pickIds.map((id) => [
        id,
        {
          count: counts.get(id) ?? 0,
          givers: given.filter((row) => row.pick_id === id).map((row) => toPerson(row.user_id, row.giver, people)),
          canChange,
        },
      ]),
    ),
  };
}
