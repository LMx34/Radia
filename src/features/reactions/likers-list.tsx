import type { ReactNode } from "react";
import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { YouPill } from "@/components/you-pill";
import type { Person } from "./types";

const ROW = "flex items-center gap-3 px-2 py-2";

// Everyone who liked something, newest first, for the "Likes" sheet. With
// `onOpenProfile`, names lead to profiles (it's called as one is opened);
// without it, they're just names. Someone you can't see is "Someone", muted,
// and never a link.
// `mark` is drawn at the end of every row (a golden record's sheet).
export function LikersList({
  likers,
  you,
  onOpenProfile,
  mark,
}: {
  likers: Person[];
  you: Person;
  onOpenProfile?: () => void;
  mark?: ReactNode;
}) {
  return (
    <ul data-likers className="flex flex-col">
      {likers.map((person) => {
        const hidden = person.name === null;
        const row = (
          <>
            <Avatar name={person.name ?? "?"} photo={person.photo} size="md" />
            <span className="min-w-0 truncate font-semibold">{person.name ?? "Someone"}</span>
            {person.id === you.id && <YouPill />}
            {mark && <span className="ml-auto shrink-0">{mark}</span>}
          </>
        );
        if (!onOpenProfile) {
          return (
            <li key={person.id} className={`${ROW} ${hidden ? "text-text-muted" : ""}`}>
              {row}
            </li>
          );
        }
        return (
          <li key={person.id}>
            {hidden ? (
              <div className={`${ROW} text-text-muted`}>{row}</div>
            ) : (
              <Link
                href={`/people/${person.id}`}
                onClick={onOpenProfile}
                className={`${ROW} rounded-[14px] transition hover:bg-surface-raised active:bg-lilac-tint`}
              >
                {row}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
