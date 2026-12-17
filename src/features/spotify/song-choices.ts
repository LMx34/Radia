import "server-only";
import { after } from "next/server";
import type { ChosenFrom } from "@/features/spotify/listening";
import { createAdminClient } from "@/lib/supabase/admin";

// Where a pick's or Midweek Mix answer's song was chosen from (search, a
// suggestion or a playlist), for the admin centre's counts. Kept in the
// server-only song_choices table, never on the pick or answer (friends can
// read those, and it would show who has connected Spotify).
//
// Written after the answer has gone (after()), with the secret key; a
// failure is only logged. The save itself stays with the person's own login.

const BRISBANE_OFFSET_MS = 10 * 60 * 60 * 1000; // UTC+10, no daylight saving

// Today's date in Brisbane, as YYYY-MM-DD.
function brisbaneDate(now = Date.now()): string {
  return new Date(now + BRISBANE_OFFSET_MS).toISOString().slice(0, 10);
}

// After a pick is saved. `previousPickId` is the pick as it was before
// (null if there wasn't one). `sameSong`: it already had this song (only the
// caption changed), so its record is kept as it was; a different song
// replaces the record, with the new time chosen.
export function recordPickChoice(input: {
  userId: string;
  revealAt: string;
  previousPickId: string | null;
  source: ChosenFrom;
  sameSong: boolean;
}) {
  const chosenOn = brisbaneDate();
  const chosenAt = new Date().toISOString();
  after(async () => {
    const admin = createAdminClient();
    const { data: pick, error } = await admin
      .from("picks")
      .select("id")
      .eq("user_id", input.userId)
      .eq("reveal_at", input.revealAt)
      .maybeSingle();
    if (error || !pick) {
      if (error) console.error("Finding a pick to record its source failed:", error.code);
      return;
    }
    // The record of the pick as it was: kept (following the pick) for the
    // same song, otherwise replaced below.
    if (input.previousPickId !== null && input.previousPickId !== pick.id) {
      const previous = admin.from("song_choices");
      const { error: moveError } = input.sameSong
        ? await previous.update({ pick_id: pick.id }).eq("pick_id", input.previousPickId)
        : await previous.delete().eq("pick_id", input.previousPickId);
      if (moveError) console.error("Updating where a pick came from failed:", moveError.code);
    }
    // Only the caption changed: the record stays as it was (and a pick from
    // before records began gets none, as nobody knows where it came from).
    if (input.sameSong) return;
    const { error: saveError } = await admin
      .from("song_choices")
      .upsert(
        { pick_id: pick.id, user_id: input.userId, source: input.source, chosen_on: chosenOn, chosen_at: chosenAt },
        { onConflict: "pick_id" },
      );
    if (saveError) console.error("Recording where a pick came from failed:", saveError.code);
  });
}

// After a Midweek Mix answer is saved (its song can never change).
export function recordMixChoice(input: { userId: string; promptId: string; source: ChosenFrom }) {
  const chosenOn = brisbaneDate();
  const chosenAt = new Date().toISOString();
  after(async () => {
    const admin = createAdminClient();
    const { data: answer, error } = await admin
      .from("mix_answers")
      .select("id")
      .eq("prompt_id", input.promptId)
      .eq("user_id", input.userId)
      .maybeSingle();
    if (error || !answer) {
      if (error) console.error("Finding an answer to record its source failed:", error.code);
      return;
    }
    const { error: saveError } = await admin
      .from("song_choices")
      .upsert(
        { mix_answer_id: answer.id, user_id: input.userId, source: input.source, chosen_on: chosenOn, chosen_at: chosenAt },
        { onConflict: "mix_answer_id", ignoreDuplicates: true },
      );
    if (saveError) console.error("Recording where an answer came from failed:", saveError.code);
  });
}
