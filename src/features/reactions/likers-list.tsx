import type { ReactNode } from "react";
import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { YouPill } from "@/components/you-pill";
import { AddFriend, NOT_FRIEND_NAME, NotFriendNote } from "./not-friend";
import { isNotFriend } from "./people";
import type { Person } from "./types";

const ROW = "flex items-center gap-3 px-2 py-2";

// Everyone who liked something, newest first, for the "Likes" sheet. Names lead
// to profiles (`onOpenProfile` is called as one is opened), and anyone who isn't
// your friend is marked. Someone who couldn't be looked up is "Someone", muted,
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
  onOpenProfile: () => void;
  mark?: ReactNode;
}) {
  return (
    <ul data-likers className="flex flex-col">
      {likers.map((person) => {
        const hidden = person.name === null;
        const notFriend = isNotFriend(person, you.id);
        const row = (
          <>
            <Avatar name={person.name ?? "?"} photo={person.photo} size="md" />
            <span className={`min-w-0 truncate font-semibold${notFriend ? ` ${NOT_FRIEND_NAME}` : ""}`}>{person.name ?? "Someone"}</span>
            {notFriend && <NotFriendNote />}
            {person.id === you.id && <YouPill />}
            {mark && <span className="ml-auto shrink-0">{mark}</span>}
          </>
        );
        return (
          <li key={person.id} data-not-friend={notFriend ? "" : undefined} className={notFriend ? "flex items-center gap-2" : undefined}>
            {hidden ? (
              <div className={`${ROW} text-text-muted`}>{row}</div>
            ) : (
              <Link
                href={`/people/${person.id}`}
                onClick={onOpenProfile}
                className={`${ROW} rounded-[14px] transition hover:bg-surface-raised active:bg-lilac-tint${notFriend ? " min-w-0 flex-1" : ""}`}
              >
                {row}
              </Link>
            )}
            {notFriend && <AddFriend key={person.relation} person={person} className="pr-2" />}
          </li>
        );
      })}
    </ul>
  );
}
