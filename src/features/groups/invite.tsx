"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { Avatar } from "@/components/avatar";
import { BottomSheet, useCloseSheet } from "@/components/bottom-sheet";
import { PRIMARY_BUTTON } from "@/components/buttons";
import { INPUT_CLASS } from "@/components/form-parts";
import { CodeRow } from "@/features/codes/sheet";
import { addFriendsToGroup } from "@/features/groups/actions";
import { matching, MAX_FRIENDS_AT_ONCE, SEARCH_ABOVE, type FriendToAdd } from "@/features/groups/friends";

// "Invite people" on a group's page: a sheet with "Add friends" above the
// group's code (`children`). "Add friends" opens the list of your friends who
// aren't in yet, in place of it. A group you've just made opens with that
// list already up (`startAdding`); closing it skips it.
export function InvitePeople({
  groupId,
  groupName,
  code,
  shownCode,
  friends,
  startAdding,
  children,
}: {
  groupId: string;
  groupName: string;
  code: string;
  shownCode: string;
  friends: FriendToAdd[] | null; // null if they couldn't be loaded
  startAdding: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState<"invite" | "add" | null>(startAdding ? "add" : null);

  // So a refresh, or coming back to the page, doesn't open it again. (With no
  // state of its own, Next.js updates its copy of the address too. Otherwise
  // adding friends would put ?add=1 back, as a page of its own to go back to.)
  useEffect(() => {
    if (startAdding) window.history.replaceState(null, "", window.location.pathname);
  }, [startAdding]);

  return (
    <>
      <CodeRow label="Invite people" code={code} shownCode={shownCode} onOpen={() => setOpen("invite")} />
      {open === "invite" && (
        <BottomSheet title={`Invite people to ${groupName}`} onClose={() => setOpen(null)}>
          <button type="button" data-add-friends onClick={() => setOpen("add")} className={`mt-2 mb-4 w-full ${PRIMARY_BUTTON}`}>
            Add friends
          </button>
          <p className="mb-2 text-center text-sm text-text-muted">Or share the code with anyone</p>
          {children}
        </BottomSheet>
      )}
      {open === "add" && <AddFriends groupId={groupId} groupName={groupName} friends={friends} onClose={() => setOpen(null)} />}
    </>
  );
}

function AddFriends({
  groupId,
  groupName,
  friends,
  onClose,
}: {
  groupId: string;
  groupName: string;
  friends: FriendToAdd[] | null;
  onClose: () => void;
}) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [search, setSearch] = useState("");
  const all = friends ?? [];
  const searchable = all.length > SEARCH_ABOVE;
  // Without the box there's no search, even if the list has just got shorter.
  const shown = searchable ? matching(all, search) : all;
  // Only people still in the list: it's refreshed after adding some.
  const chosen = all.filter((friend) => friend.canAdd && ticked.has(friend.id)).map((friend) => friend.id);

  function toggle(id: string) {
    setTicked((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  return (
    <BottomSheet
      title={`Add friends to ${groupName}`}
      onClose={onClose}
      tall={all.length > 0}
      footer={all.length > 0 && <AddButton groupId={groupId} chosen={chosen} />}
    >
      {all.length === 0 && (
        <p className="py-6 text-center text-sm text-balance text-text-muted">
          {friends === null
            ? "Your friends couldn’t be loaded. Please try again in a moment."
            : "You have no more friends to add. You can still share the group’s code from “Invite people”."}
        </p>
      )}
      {searchable && (
        <input
          type="search"
          aria-label="Search your friends"
          placeholder="Search your friends"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          autoComplete="off"
          className={`mt-1 mb-2 ${INPUT_CLASS}`}
        />
      )}
      <ul className="flex flex-col divide-y divide-divider">
        {shown.map((friend) => (
          <li key={friend.id}>
            <label
              data-friend-to-add={friend.id}
              className={`flex min-h-[52px] items-center gap-3 py-2 ${friend.canAdd ? "cursor-pointer" : ""}`}
            >
              <span className={friend.canAdd ? "" : "opacity-50"}>
                <Avatar name={friend.name} photo={friend.photo} />
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block truncate font-semibold ${friend.canAdd ? "" : "text-text-muted"}`}>{friend.name}</span>
                {!friend.canAdd && <span className="block text-sm text-text-muted">Send them the code instead</span>}
              </span>
              <input
                type="checkbox"
                disabled={!friend.canAdd}
                checked={friend.canAdd && ticked.has(friend.id)}
                onChange={() => toggle(friend.id)}
                className="size-6 shrink-0 accent-lilac disabled:opacity-30"
              />
            </label>
          </li>
        ))}
      </ul>
      {all.length > 0 && shown.length === 0 && (
        <p className="py-6 text-center text-sm text-text-muted">None of your friends match “{search.trim()}”.</p>
      )}
    </BottomSheet>
  );
}

// Inside the sheet, so it can slide it away once everyone's in.
function AddButton({ groupId, chosen }: { groupId: string; chosen: string[] }) {
  const close = useCloseSheet();
  const [error, setError] = useState("");
  const [adding, startAdding] = useTransition();
  const tooMany = chosen.length > MAX_FRIENDS_AT_ONCE;

  function add() {
    setError("");
    startAdding(async () => {
      const result = await addFriendsToGroup(groupId, chosen).catch(() => ({ error: "Couldn’t add them. Please try again." }));
      if (result.error) setError(result.error);
      else close();
    });
  }

  return (
    <>
      <p aria-live="polite" className="text-center text-sm font-medium text-rose-tint-text not-empty:mb-2">
        {tooMany ? `Please add up to ${MAX_FRIENDS_AT_ONCE} friends at a time.` : error}
      </p>
      <button
        type="button"
        data-add-chosen
        disabled={adding || tooMany || chosen.length === 0}
        onClick={add}
        className={`w-full ${PRIMARY_BUTTON}`}
      >
        {adding ? "One moment…" : chosen.length === 0 ? "Add" : chosen.length === 1 ? "Add 1 friend" : `Add ${chosen.length} friends`}
      </button>
    </>
  );
}
