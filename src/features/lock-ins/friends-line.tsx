import Link from "next/link";
import type { ReactNode } from "react";
import { getMyUpcomingPick } from "@/features/pick/my-pick";
import { getFriendLockIns } from "./status";

// On Home, under the stereo: how many of your friends have locked in their
// song for the upcoming reveal (never which songs), or, if none have yet, a
// nudge to be the first. It opens People, where each friend who's picked
// has a green ring (or the song picker, when the nudge is for you). Nothing
// shows for someone with no friends, or if anything goes wrong.
export async function FriendsLockedIn() {
  const [lockIns, { pick }] = await Promise.all([getFriendLockIns(), getMyUpcomingPick()]);
  if (!lockIns || lockIns.total === 0) return null;
  const count = lockIns.lockedIn.size;
  const youHavePicked = Boolean(pick);

  let message: ReactNode;
  if (count === 0) {
    message = youHavePicked ? (
      <>
        <Green>You’re first on air!</Green> None of your friends have locked in yet.
      </>
    ) : (
      <>
        The airwaves are quiet… <Green>be the first</Green> of your friends to lock in!
      </>
    );
  } else if (count === lockIns.total && count > 1) {
    message = (
      <>
        <Green>All {count}</Green> of your friends have locked in their song of the week!
      </>
    );
  } else {
    message = (
      <>
        <Green>{count}</Green> of your friends {count === 1 ? "has" : "have"} locked in their song of the
        week!
      </>
    );
  }

  return (
    <Link
      href={count === 0 && !youHavePicked ? "/pick" : "/people"}
      data-friends-locked-in={count}
      className="max-w-xs text-sm text-balance text-mist hover:text-lilac-soft"
    >
      {message}
    </Link>
  );
}

// The same green as the rings around friends who've picked, kept on one line.
function Green({ children }: { children: ReactNode }) {
  return <span className="font-semibold whitespace-nowrap text-[#4ade80]">{children}</span>;
}
