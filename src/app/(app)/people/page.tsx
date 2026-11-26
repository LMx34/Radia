import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Avatar } from "@/components/avatar";
import { Card } from "@/components/card";
import { getCurrentUser } from "@/lib/auth";
import { getRevealTimes } from "@/lib/reveal";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "People" };

// Everyone in Radia. Tap someone to see their profile and past picks.
export default function PeoplePage() {
  return (
    <>
      <h1 className="text-2xl font-semibold">People</h1>
      <Suspense fallback={<PeopleSkeleton />}>
        <PeopleList />
      </Suspense>
    </>
  );
}

async function PeopleList() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  // Count only revealed picks, so nobody's upcoming pick is given away.
  const { now } = await getRevealTimes();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, display_name, avatar_url, picks(count)")
    .lte("picks.reveal_at", new Date(now).toISOString())
    .order("display_name");

  if (error) {
    console.error("Loading People failed:", error.code, error.message);
    return (
      <Card>
        <p className="text-rose-300">We couldn’t load everyone. Please refresh the page.</p>
      </Card>
    );
  }

  const people = data.map((person) => ({
    id: person.id,
    name: person.display_name,
    photo: person.avatar_url,
    picks: person.picks[0]?.count ?? 0,
    isYou: person.id === user.id,
  }));

  return (
    <>
      <p className="mt-1 mb-5 text-sm text-mist">
        {people.length === 1 ? "1 person" : `${people.length} people`} in Radia
      </p>
      <ul className="flex flex-col gap-2">
        {people.map((person) => (
          <li key={person.id}>
            <Link
              href={`/people/${person.id}`}
              className="flex items-center gap-3 rounded-2xl border border-lilac/15 bg-plum/70 p-3 transition hover:border-lilac/40 hover:bg-plum"
            >
              <Avatar name={person.name} photo={person.photo} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate font-semibold">{person.name}</span>
                  {person.isYou && (
                    <span className="shrink-0 rounded-full bg-lilac/15 px-2 py-0.5 text-xs font-semibold text-lilac">
                      You
                    </span>
                  )}
                </span>
                <span className="block text-sm text-mist">
                  {person.picks === 1 ? "1 pick" : `${person.picks} picks`}
                </span>
              </span>
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                className="size-5 shrink-0 text-mist"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9 6l6 6-6 6" />
              </svg>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function PeopleSkeleton() {
  return (
    <div className="mt-11 flex flex-col gap-2 motion-safe:animate-pulse">
      <p className="sr-only">Loading everyone…</p>
      {[0, 1, 2].map((key) => (
        <div
          key={key}
          aria-hidden="true"
          className="flex items-center gap-3 rounded-2xl border border-lilac/10 bg-plum/50 p-3"
        >
          <div className="size-10 rounded-full bg-grape/60" />
          <div className="space-y-2">
            <div className="h-4 w-32 rounded-full bg-grape/60" />
            <div className="h-3 w-16 rounded-full bg-grape/40" />
          </div>
        </div>
      ))}
    </div>
  );
}
