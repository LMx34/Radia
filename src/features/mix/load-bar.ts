import "server-only";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/features/auth/current-user";
import { getCurrentMixPrompt, listMixAnswerers, listMixAnswers, listMixViewedIds } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";
import type { BarPerson } from "./bar";
import { readClock } from "./home-cd";
import { mixState } from "./state";

// What the Feed's story bar needs, read as the signed-in person (so the
// database's rules decide what's readable):
// - "hidden": no prompt has opened yet, or it couldn't be loaded (the Feed
//   carries on without the bar);
// - "ready": the current prompt, you (and whether you've answered), your
//   people who have answered it (earliest answer first) and the server's
//   clock.
export type LoadedBar =
  | { status: "hidden" }
  | {
      status: "ready";
      prompt: { id: string; prompt: string; opens_at: string | null; closes_at: string | null };
      you: { id: string; name: string; photo: string | null; answered: boolean };
      people: BarPerson[];
      now: number;
    };

// Once you can see the answers (you've answered, or it has closed), each
// person comes with their answer and whether you've viewed it. Before that,
// only who has answered (names and photos, never songs), all unviewed.
// Reads the request's cookies and the clock, so render it inside <Suspense>.
export async function loadStoryBar(): Promise<LoadedBar> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  try {
    const db = await createClient();
    const prompt = await getCurrentMixPrompt(db);
    if (!prompt) return { status: "hidden" };

    const [rows, now] = await Promise.all([listMixAnswers(db, prompt.id), readClock()]);
    const answered = rows.some((row) => row.user_id === user.id);

    let people: BarPerson[];
    if (answered || mixState(prompt, now) !== "open") {
      const theirs = rows.filter((row) => row.user_id !== user.id);
      const viewed = new Set(await listMixViewedIds(db, theirs.map((row) => row.id)));
      people = theirs.map((row) => ({
        userId: row.user_id,
        name: row.author?.display_name ?? "Someone",
        photo: row.author?.avatar_url ?? null,
        answerId: row.id,
        viewed: viewed.has(row.id),
      }));
    } else {
      people = (await listMixAnswerers(db, prompt.id)).map((person) => ({
        userId: person.person_id,
        name: person.person_name,
        photo: person.person_photo,
        answerId: null,
        viewed: false,
      }));
    }

    return {
      status: "ready",
      prompt: { id: prompt.id, prompt: prompt.prompt, opens_at: prompt.opens_at, closes_at: prompt.closes_at },
      you: { id: user.id, name: user.displayName, photo: user.photo, answered },
      people,
      now,
    };
  } catch (error) {
    console.error("Loading the Midweek Mix story bar failed:", error instanceof Error ? error.message : error);
    return { status: "hidden" };
  }
}
