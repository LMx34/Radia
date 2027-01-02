import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { newPersonalCode } from "@/features/people/actions";
import { Avatar } from "@/components/avatar";
import { CAPS_LABEL } from "@/components/buttons";
import { CodeCard } from "@/features/codes/card";
import { CodeSheetButton } from "@/features/codes/sheet";
import { FriendButtons } from "@/features/people/friend-buttons";
import { GroupDot } from "@/features/people/group-tag";
import { ConfirmButton, PeopleActions } from "@/features/people/forms";
import { PeopleSearch } from "@/features/people/search";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { getCurrentUser } from "@/features/auth/current-user";
import { codePath, formatCode } from "@/features/codes/codes";
import { getSiteOrigin } from "@/features/codes/site";
import { LockedInRing } from "@/features/lock-ins/ring";
import { getFriendLockIns } from "@/features/lock-ins/status";
import { StreakFlame } from "@/features/streaks/flame";
import { getMyGroupStreaks } from "@/features/streaks/streaks";
import { getFriendSuggestions } from "@/features/suggestions/load";
import { SuggestionList } from "@/features/suggestions/list";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "People" };

// Your people: friend requests waiting for you, a search to find friends by
// name, your code (a row that opens it, with its QR code, in a slide-up
// sheet, so friends can add you), with "People you might know" just above
// it, buttons to add a friend or join or create
// a group, then your groups and your friends. You see these
// people's songs and they see yours; nobody else does. Friends who've
// picked a song for the upcoming reveal have a green ring around their
// photo (never showing which song). A group a friend has
// added you to says "New" until you open it.
export default function PeoplePage() {
  return (
    <>
      <PullToRefresh />
      <h1 className="text-2xl font-semibold tracking-[-0.3px]">People</h1>
      <p className="mt-1 mb-5 text-sm text-balance text-text-muted">
        Your friends and groups. You see each other’s songs, and nobody else does.
      </p>
      <Suspense fallback={<PeopleSkeleton />}>
        <People />
      </Suspense>
    </>
  );
}

async function People() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const supabase = await createClient();
  const [origin, friendLockIns, groupStreaks, suggestions, codeResult, friendsResult, groupsResult, requestsResult, newGroupsResult] = await Promise.all([
    getSiteOrigin(),
    getFriendLockIns(),
    getMyGroupStreaks(),
    getFriendSuggestions(),
    supabase.from("personal_codes").select("code").eq("user_id", user.id).maybeSingle(),
    supabase
      .from("friendships")
      .select("friend:profiles!friendships_friend_id_fkey(id, display_name, avatar_url)")
      .eq("user_id", user.id),
    supabase.from("groups").select("id, name, colour, group_members(count)").order("name"),
    supabase.rpc("my_friend_requests"),
    supabase.from("unseen_group_adds").select("group_id").eq("user_id", user.id),
  ]);
  for (const { error } of [codeResult, friendsResult, groupsResult, requestsResult, newGroupsResult]) {
    if (error) console.error("Loading People failed:", error.code, error.message);
  }

  const requests = requestsResult.data ?? [];
  const code = codeResult.data?.code;
  const friends = (friendsResult.data ?? [])
    .flatMap((row) => (row.friend ? [row.friend] : []))
    .sort((one, other) => one.display_name.localeCompare(other.display_name, "en-GB"));
  const newGroups = new Set((newGroupsResult.data ?? []).map((row) => row.group_id));
  const groups = (groupsResult.data ?? []).map((group) => ({
    id: group.id,
    name: group.name,
    colour: group.colour,
    members: group.group_members[0]?.count ?? 0,
    streak: groupStreaks.get(group.id),
    isNew: newGroups.has(group.id),
  }));

  return (
    <div className="flex flex-col gap-6">
      {requests.length > 0 && (
        <section aria-label="Friend requests">
          <SectionHeading count={requests.length}>Friend requests</SectionHeading>
          <ul className="flex flex-col gap-2">
            {requests.map((request) => {
              const person = (
                <>
                  <Avatar name={request.person_name} photo={request.person_photo} />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{request.person_name}</span>
                    <span className="block truncate text-sm text-text-muted">Wants to be friends</span>
                  </span>
                </>
              );
              return (
                <li
                  key={request.person_id}
                  data-request-from={request.person_id}
                  className="rounded-[18px] border border-rose-tint-line bg-surface p-3.5"
                >
                  {/* Only people you're in a group with have a profile you can open. */}
                  {request.connected ? (
                    <Link
                      href={`/people/${request.person_id}`}
                      className="flex items-center gap-3 hover:text-lilac-hover"
                    >
                      {person}
                    </Link>
                  ) : (
                    <div className="flex items-center gap-3">{person}</div>
                  )}
                  {/* Under the name, lined up with it (past the photo). */}
                  <div className="mt-2.5 pl-[3.25rem]">
                    <FriendButtons
                      personId={request.person_id}
                      name={request.person_name}
                      relation="received"
                      align="start"
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <PeopleSearch />

      <SuggestionList suggestions={suggestions} />

      {code && (
        <CodeSheetButton label="Your code" code={code} shownCode={formatCode(code)} title="Your code">
          <CodeCard
            code={code}
            link={origin + codePath("person", code)}
            hint="Friends scan it, or type the code, to add you."
            share={{
              title: "Add me on Radia",
              text: "Add me on Radia: we each pick one song, revealed every Sunday.",
            }}
          >
            <ConfirmButton
              action={newPersonalCode}
              title="Get a new code?"
              message="Your current code and QR code will stop working. Friends you already have stay friends."
              confirmLabel="Get a new code"
            >
              New code
            </ConfirmButton>
          </CodeCard>
        </CodeSheetButton>
      )}

      <PeopleActions />

      <section>
        <SectionHeading count={groups.length}>Your groups</SectionHeading>
        {groups.length === 0 ? (
          <Note>No groups yet. Create one, or join one with its code.</Note>
        ) : (
          <ul className={LIST_CLASS}>
            {groups.map((group) => (
              <li key={group.id}>
                <Link href={`/groups/${group.id}`} className={ROW_CLASS}>
                  <span className="grid size-10 shrink-0 place-items-center rounded-[12px] border border-line-strong bg-avatar">
                    <GroupDot colour={group.colour} className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="min-w-0 truncate font-semibold">{group.name}</span>
                      <StreakFlame weeks={group.streak} />
                      {group.isNew && (
                        <span
                          data-new-group
                          className="shrink-0 rounded-full bg-lilac-tint px-2 py-0.5 text-[11px] font-medium text-lilac-tint-text"
                        >
                          New
                        </span>
                      )}
                    </span>
                    <span className="block text-sm text-text-muted">
                      {group.members === 1 ? "1 member" : `${group.members} members`}
                    </span>
                  </span>
                  <Chevron />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionHeading count={friends.length}>Your friends</SectionHeading>
        {friends.length === 0 ? (
          <Note>No friends yet. Share your code, or add a friend with theirs.</Note>
        ) : (
          <ul className={LIST_CLASS}>
            {friends.map((friend) => {
              const lockedIn = Boolean(friendLockIns?.lockedIn.has(friend.id));
              return (
                <li key={friend.id} data-friend={friend.id}>
                  <Link href={`/people/${friend.id}`} className={ROW_CLASS}>
                    <LockedInRing lockedIn={lockedIn}>
                      <Avatar name={friend.display_name} photo={friend.avatar_url} />
                    </LockedInRing>
                    <span className="min-w-0 flex-1 truncate font-semibold">
                      {friend.display_name}
                      {lockedIn && <span className="sr-only"> (locked in)</span>}
                    </span>
                    <Chevron />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

// Friends and groups: rows of at least 52px, with dividers, in one card.
const LIST_CLASS = "flex flex-col divide-y divide-divider overflow-hidden rounded-[18px] border border-line bg-surface";
const ROW_CLASS = "flex min-h-[52px] items-center gap-3 px-3.5 py-2.5 transition hover:bg-surface-raised";

function SectionHeading({ count, children }: { count: number; children: ReactNode }) {
  return (
    <h2 className={`mb-3 ${CAPS_LABEL}`}>
      {children} <span className="font-normal text-text-muted">({count})</span>
    </h2>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="rounded-[18px] border border-dashed border-line-strong p-4 text-sm text-text-muted">{children}</p>;
}

function Chevron() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-5 shrink-0 text-icon-idle"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function PeopleSkeleton() {
  return (
    <div className="flex flex-col gap-6 motion-safe:animate-pulse">
      <p className="sr-only">Loading your people…</p>
      <div aria-hidden="true" className="h-[5.5rem] rounded-[18px] bg-surface" />
      <div aria-hidden="true" className="h-48 rounded-[18px] bg-surface" />
      <div aria-hidden="true" className="grid grid-cols-3 gap-2">
        {[0, 1, 2].map((key) => (
          <div key={key} className="h-20 rounded-2xl bg-surface" />
        ))}
      </div>
      {[0, 1].map((key) => (
        <div key={key} aria-hidden="true" className="flex items-center gap-3 rounded-2xl bg-surface p-3">
          <div className="size-10 rounded-full bg-surface-raised" />
          <div className="h-4 w-32 rounded-full bg-surface-raised" />
        </div>
      ))}
    </div>
  );
}
