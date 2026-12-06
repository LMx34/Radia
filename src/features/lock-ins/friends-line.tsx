import Link from "next/link";
import type { ReactNode } from "react";
import { getMyUpcomingPick } from "@/features/pick/my-pick";
import { getFriendLockIns } from "./status";
import { lockInLine } from "./wording";

// On Home, under the stereo: how many of your friends have locked in their
// song for the upcoming reveal (never which songs), or, if none have yet, a
// nudge to be the first. It opens People, where each friend who's picked
// has a jade ring (or the song picker, when the nudge is for you). The
// number is in jade, a little bolder and larger. Nothing
// shows for someone with no friends, or if anything goes wrong.
export async function FriendsLockedIn() {
  const [lockIns, { pick }] = await Promise.all([getFriendLockIns(), getMyUpcomingPick()]);
  if (!lockIns) return null;
  const line = lockInLine(lockIns.lockedIn.size, lockIns.total, Boolean(pick));
  if (!line) return null;
  const { count } = line;

  let message: ReactNode;
  if (line.kind === "first-on-air") {
    message = (
      <>
        <Lit>You’re first on air!</Lit> None of your friends have locked in yet.
      </>
    );
  } else if (line.kind === "be-first") {
    message = (
      <>
        The airwaves are quiet… <Lit>be the first</Lit> of your friends to lock in!
      </>
    );
  } else if (line.kind === "all") {
    message = (
      <>
        <Lit>All</Lit> <Count>{count}</Count> of your friends have locked in their song of the week!
      </>
    );
  } else {
    message = (
      <>
        <Count>{count}</Count> of your friends {count === 1 ? "has" : "have"} locked in their song of the
        week!
      </>
    );
  }

  return (
    <Link
      href={line.href}
      data-friends-locked-in={count}
      className="max-w-xs text-sm text-balance text-text-muted hover:text-text-2"
    >
      {message}
    </Link>
  );
}

// Key words, in lilac, kept on one line.
function Lit({ children }: { children: ReactNode }) {
  return <span className="font-semibold whitespace-nowrap text-lilac">{children}</span>;
}

// The number of friends locked in: jade (the "locked in" colour, as on the
// rings), a little bolder and larger than the words around it.
function Count({ children }: { children: ReactNode }) {
  return <span className="text-base font-bold whitespace-nowrap text-jade tabular-nums">{children}</span>;
}
