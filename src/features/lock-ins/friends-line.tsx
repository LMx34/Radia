import Link from "next/link";
import type { ReactNode } from "react";
import { getMyUpcomingPick } from "@/features/pick/my-pick";
import { getFriendLockIns } from "./status";
import { lockInLine } from "./wording";

// On Home, under the stereo: how many of your friends have locked in their
// song for the upcoming reveal (never which songs), or, if none have yet, a
// nudge to be the first. It opens People, where each friend who's picked
// has a lilac ring (or the song picker, when the nudge is for you). Nothing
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
        <Lit>All {count}</Lit> of your friends have locked in their song of the week!
      </>
    );
  } else {
    message = (
      <>
        <Lit>{count}</Lit> of your friends {count === 1 ? "has" : "have"} locked in their song of the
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

// The same lilac as the rings around friends who've picked, kept on one line.
function Lit({ children }: { children: ReactNode }) {
  return <span className="font-semibold whitespace-nowrap text-lilac">{children}</span>;
}
