"use client";

import { useState } from "react";
import { Switch } from "@/components/switch";
import { setFriendsCanAdd } from "@/features/groups/actions";

// Settings, Groups: whether friends can add you to their groups.
// `friendsCanAdd` is null if it couldn't be loaded, so it never shows the
// wrong answer.
export function GroupSettings({ friendsCanAdd }: { friendsCanAdd: boolean | null }) {
  const [on, setOn] = useState(friendsCanAdd);
  const [note, setNote] = useState("");

  async function flip(next: boolean) {
    setOn(next);
    setNote("");
    const { ok } = await setFriendsCanAdd(next).catch(() => ({ ok: false }));
    if (!ok) {
      setOn(!next);
      setNote("That didn’t save. Please try again.");
    }
  }

  return (
    <section aria-labelledby="groups-heading">
      <h2 id="groups-heading" className="text-lg font-semibold">
        Groups
      </h2>
      {on === null ? (
        <p className="mt-1 text-sm text-text-muted">This setting couldn’t be loaded. Please try again in a moment.</p>
      ) : (
        <Switch
          id="friends-can-add"
          label="Friends can add me to groups"
          hint="Turn this off and you’ll only join groups with a code."
          on={on}
          onChange={(next) => void flip(next)}
        />
      )}
      <p aria-live="polite" className="text-sm font-medium text-text-2 empty:hidden">
        {note}
      </p>
    </section>
  );
}
