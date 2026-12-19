import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CAPS_LABEL } from "@/components/buttons";
import { notFound, redirect } from "next/navigation";
import { leaveGroup, newGroupCode, removeGroupMember } from "@/features/people/actions";
import { Avatar } from "@/components/avatar";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { CodeCard } from "@/features/codes/card";
import { CodeSheetButton } from "@/features/codes/sheet";
import { GroupDot } from "@/features/people/group-tag";
import { ConfirmButton } from "@/features/people/forms";
import { getCurrentUser } from "@/features/auth/current-user";
import { codePath, formatCode } from "@/features/codes/codes";
import { LockInProgress } from "@/features/lock-ins/progress";
import { LockedInRing } from "@/features/lock-ins/ring";
import { getGroupLockIns } from "@/features/lock-ins/status";
import { StreakFlame } from "@/features/streaks/flame";
import { getGroupStreak } from "@/features/streaks/streaks";
import { SaveWeek } from "@/features/spotify/save-week-section";
import { isUuid } from "@/lib/ids";
import { getSiteOrigin } from "@/features/codes/site";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Group" };

// One of your groups: its streak (a flame beside the name, from 2 weeks in a
// row with every member picking), who's locked in for the upcoming reveal
// ("7/12 locked in", and a green ring around the photo of each member who's
// picked, never showing which song), its invite code and QR code, and who's in it. The
// creator can replace the code and remove people; anyone can leave. Only
// members can open this page (the database hides groups from everyone else).
export default function GroupPage({ params }: PageProps<"/groups/[id]">) {
  return (
    <>
      <PullToRefresh />
      <Suspense fallback={<GroupSkeleton />}>
        {params.then(({ id }) => (
          <Group id={id} />
        ))}
      </Suspense>
    </>
  );
}

async function Group({ id }: { id: string }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const [origin, lockIns, streak, { data: group, error }] = await Promise.all([
    getSiteOrigin(),
    getGroupLockIns(id),
    getGroupStreak(id),
    supabase
      .from("groups")
      .select(
        "id, name, colour, invite_code, created_by, group_members(joined_at, member:profiles(id, display_name, avatar_url))",
      )
      .eq("id", id)
      .maybeSingle(),
  ]);
  if (error) console.error("Loading a group failed:", error.code, error.message);
  if (!group) notFound();

  const members = group.group_members
    .flatMap(({ joined_at, member }) => (member ? [{ ...member, joinedAt: joined_at }] : []))
    .sort((one, other) => Date.parse(one.joinedAt) - Date.parse(other.joinedAt));
  const isCreator = group.created_by === user.id;
  const creator = members.find((member) => member.id === group.created_by);
  const lastOneIn = members.length === 1;
  // Left out if it couldn't be worked out.
  const lockedIn = lockIns?.lockedIn ?? null;

  return (
    <>
      <Link href="/people" className="inline-flex min-h-11 items-center text-sm font-semibold text-lilac hover:underline">
        ← People
      </Link>
      <header className="mt-3 mb-5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h1 className="flex min-w-0 items-center gap-3 text-2xl font-semibold tracking-[-0.3px]">
            <GroupDot colour={group.colour} className="size-4" />
            <span className="min-w-0 break-words">{group.name}</span>
            <StreakFlame weeks={streak} size="md" />
          </h1>
          {/* "Turn into a playlist" with this group's picks of the latest week,
              right of the heading, for people who've connected Spotify. */}
          <Suspense fallback={null}>
            <SaveWeek target={{ kind: "group", groupId: group.id }} here={`/groups/${group.id}`} />
          </Suspense>
        </div>
        <p className="mt-1 text-sm text-text-muted">
          {members.length === 1 ? "1 member" : `${members.length} members`}
          {isCreator ? " · You created this group" : creator ? ` · Created by ${creator.display_name}` : ""}
        </p>
        {lockedIn && (
          <LockInProgress
            lockedIn={members.filter((member) => lockedIn.has(member.id)).length}
            members={members.length}
            colour={group.colour}
          />
        )}
      </header>

      <CodeSheetButton
        label="Invite people"
        code={group.invite_code}
        shownCode={formatCode(group.invite_code)}
        title={`Invite people to ${group.name}`}
      >
        <CodeCard
          code={group.invite_code}
          link={origin + codePath("group", group.invite_code)}
          hint="Anyone with this code can join, so only share it with people you want in."
          share={{
            title: `Join ${group.name} on Radia`,
            text: `Join ${group.name} on Radia: we each pick one song, revealed every Sunday.`,
          }}
        >
          {isCreator && (
            <ConfirmButton
              action={newGroupCode}
              fields={{ groupId: group.id }}
              title="Make a new code?"
              message="The current code and QR code will stop working. Everyone already in the group stays in it."
              confirmLabel="Make a new code"
            >
              New code
            </ConfirmButton>
          )}
        </CodeCard>
      </CodeSheetButton>

      <section className="mt-6">
        <h2 className={`mb-3 ${CAPS_LABEL}`}>Members</h2>
        <ul className="flex flex-col divide-y divide-divider overflow-hidden rounded-[18px] border border-line bg-surface">
          {members.map((member) => {
            const isYou = member.id === user.id;
            const isLockedIn = Boolean(lockedIn?.has(member.id));
            return (
              <li
                key={member.id}
                data-member={member.id}
                className="flex min-h-[52px] items-center gap-2 px-3.5 py-2.5"
              >
                <Link
                  href={`/people/${member.id}`}
                  className="flex min-w-0 flex-1 items-center gap-3 hover:text-lilac-hover"
                >
                  <LockedInRing lockedIn={isLockedIn}>
                    <Avatar name={member.display_name} photo={member.avatar_url} />
                  </LockedInRing>
                  <span className="min-w-0 truncate font-semibold">
                    {member.display_name}
                    {isLockedIn && <span className="sr-only"> (locked in)</span>}
                  </span>
                  {isYou && (
                    <span className="shrink-0 rounded-full bg-lilac-tint px-2 py-0.5 text-[11px] font-medium text-lilac-tint-text">
                      You
                    </span>
                  )}
                  {member.id === group.created_by && (
                    <span className="shrink-0 text-xs text-text-muted">Creator</span>
                  )}
                </Link>
                {isCreator && !isYou && (
                  <ConfirmButton
                    action={removeGroupMember}
                    fields={{ groupId: group.id, memberId: member.id }}
                    title={`Remove ${member.display_name} from ${group.name}?`}
                    confirmLabel="Remove"
                    variant="small"
                  >
                    Remove
                  </ConfirmButton>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <div className="mt-8">
        <ConfirmButton
          action={leaveGroup}
          fields={{ groupId: group.id }}
          title={`Leave ${group.name}?`}
          message={
            lastOneIn
              ? "You’re the last one in it, so the group will be deleted."
              : "You’ll stop seeing the songs of anyone you only know through this group."
          }
          confirmLabel="Leave group"
          variant="danger"
        >
          Leave group
        </ConfirmButton>
      </div>
    </>
  );
}

function GroupSkeleton() {
  return (
    <div className="flex flex-col gap-5 motion-safe:animate-pulse">
      <p className="sr-only">Loading the group…</p>
      <div aria-hidden="true" className="h-8 w-48 rounded-full bg-surface-raised" />
      <div aria-hidden="true" className="h-48 rounded-[18px] bg-surface" />
      {[0, 1, 2].map((key) => (
        <div key={key} aria-hidden="true" className="flex items-center gap-3 rounded-[14px] bg-surface p-3">
          <div className="size-10 rounded-full bg-surface-raised" />
          <div className="h-4 w-32 rounded-full bg-surface-raised" />
        </div>
      ))}
    </div>
  );
}
