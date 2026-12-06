"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { INPUT_CLASS } from "@/components/form-parts";
import { FriendButtons } from "@/features/people/friend-buttons";
import { cleanNameQuery, MIN_NAME_SEARCH_LENGTH, type FoundPerson } from "@/features/people/friend-requests";
import { bringSearchToTop } from "@/lib/keyboard";
import { startTiming } from "@/features/analytics/timing-queue";

type Results = { term: string; people: FoundPerson[]; error?: string };

// Wait this long after the last key press before searching.
const SEARCH_DELAY_MS = 300;
const SEARCH_FAILED = "Search isn’t working right now. Please try again.";

// "Find friends": searches everyone on Radia by name as you type. Each
// result has a button to send a friend request (or answer one). Only names
// and photos are shown; the database makes sure of that.
export function PeopleSearch() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Results | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const request = useRef<AbortController | null>(null);

  // Cancel any waiting search when leaving the page.
  useEffect(() => {
    const pendingTimer = timer;
    const pendingRequest = request;
    return () => {
      clearTimeout(pendingTimer.current);
      pendingRequest.current?.abort();
    };
  }, []);

  function changeQuery(value: string) {
    setQuery(value);
    clearTimeout(timer.current);
    request.current?.abort();
    const term = cleanNameQuery(value);
    if (term.length >= MIN_NAME_SEARCH_LENGTH) {
      timer.current = setTimeout(() => void search(term), SEARCH_DELAY_MS);
    }
  }

  function searchNow(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    clearTimeout(timer.current);
    const term = cleanNameQuery(query);
    if (term.length >= MIN_NAME_SEARCH_LENGTH && results?.term !== term) {
      // Replaces a search still on its way, so only one is waited for (and timed).
      request.current?.abort();
      void search(term);
    }
    event.currentTarget.blur(); // hides the phone keyboard so the results show
  }

  async function search(term: string) {
    const controller = new AbortController();
    request.current = controller;
    // How long people wait for results (for the admin centre). A search
    // replaced by newer typing isn't recorded.
    const finished = startTiming("people-search");
    try {
      const response = await fetch(`/api/people?q=${encodeURIComponent(term)}`, {
        signal: controller.signal,
        cache: "no-store",
      });
      const body = (await response.json().catch(() => null)) as {
        people?: FoundPerson[];
        error?: string;
      } | null;
      if (response.ok && body?.people) {
        setResults({ term, people: body.people });
        if (!controller.signal.aborted) finished(true);
      } else {
        setResults({ term, people: [], error: body?.error ?? SEARCH_FAILED });
        if (!controller.signal.aborted) finished(false);
      }
    } catch {
      if (!controller.signal.aborted) {
        setResults({ term, people: [], error: SEARCH_FAILED });
        finished(false);
      }
    }
  }

  const term = cleanNameQuery(query);
  const ready = term.length >= MIN_NAME_SEARCH_LENGTH;
  const upToDate = ready && results?.term === term;
  const people = ready ? (results?.people ?? []) : [];
  const status = !term
    ? "They’ll get a friend request. Once they accept, you’ll see each other’s songs."
    : !ready
      ? "Keep typing…"
      : !upToDate
        ? "Searching…"
        : results.error
          ? results.error
          : results.people.length === 0
            ? `No one on Radia matches “${term}”.`
            : "";

  return (
    <section aria-label="Find friends">
      <label htmlFor="people-search" className="block text-sm font-medium text-text-2">
        Find friends
      </label>
      <div className="relative mt-2">
        <SearchIcon />
        <input
          id="people-search"
          type="search"
          value={query}
          onChange={(event) => changeQuery(event.target.value)}
          onKeyDown={searchNow}
          onFocus={(event) => bringSearchToTop(event.currentTarget)}
          placeholder="Search by name"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          aria-describedby="people-search-status"
          className={`${INPUT_CLASS} pr-12 pl-11 [&::-webkit-search-cancel-button]:hidden`}
        />
        {query && (
          <button
            type="button"
            onClick={() => changeQuery("")}
            aria-label="Clear search"
            className="absolute top-1/2 right-0.5 grid size-11 -translate-y-1/2 place-items-center rounded-full text-xl text-text-muted transition hover:bg-surface-raised hover:text-text"
          >
            ×
          </button>
        )}
      </div>

      <p id="people-search-status" aria-live="polite" className="mt-2 min-h-5 px-1 text-sm text-balance text-text-muted">
        {status}
        {upToDate && people.length > 0 && (
          <span className="sr-only">
            {people.length === 1 ? "1 person found." : `${people.length} people found.`}
          </span>
        )}
      </p>

      {people.length > 0 && (
        <ul aria-busy={!upToDate} className={`mt-1 flex flex-col gap-1 transition-opacity ${upToDate ? "" : "opacity-50"}`}>
          {people.map((person) => (
            <li key={person.id} data-person={person.id} className="flex items-center gap-3 rounded-2xl p-2">
              <PersonName person={person} />
              <FriendButtons
                key={`${person.id}-${person.relation}`}
                personId={person.id}
                name={person.name}
                relation={person.relation}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// The photo and name. People you're already connected to can be tapped to
// open their profile; for anyone else, there's nothing more to see.
function PersonName({ person }: { person: FoundPerson }) {
  const content: ReactNode = (
    <>
      <Avatar name={person.name} photo={person.photo} />
      <span className="min-w-0 truncate font-semibold">{person.name}</span>
    </>
  );
  return person.connected ? (
    <Link href={`/people/${person.id}`} className="flex min-w-0 flex-1 items-center gap-3 hover:text-lilac-hover">
      {content}
    </Link>
  ) : (
    <span className="flex min-w-0 flex-1 items-center gap-3">{content}</span>
  );
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-text-muted"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </svg>
  );
}
