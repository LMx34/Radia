import { Suspense } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { removeFriend } from "@/features/people/actions";
import { logOut } from "@/features/auth/actions";
import { Avatar } from "@/components/avatar";
import { BackLink } from "@/features/navigation/back-link";
import { CAPS_LABEL, SECONDARY_BUTTON } from "@/components/buttons";
import { REVEAL_SCHEDULE } from "@/config";
import { describeShortDate } from "@/features/reveal/weekly-time";
import { Card } from "@/components/card";
import { GoldenGridBadge } from "@/features/golden-record/grid-badge";
import { getGoldenRecordCounts } from "@/features/golden-record/load";
import { goldenRecordsLabel, hasGoldenRecords } from "@/features/golden-record/rules";
import { FriendButtons } from "@/features/people/friend-buttons";
import { ProfileNotLoaded, StrangerProfile } from "@/features/people/stranger-profile";
import { GroupTags } from "@/features/people/group-tag";
import { ConfirmButton } from "@/features/people/forms";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { YouPill } from "@/components/you-pill";
import { StreakFlame } from "@/features/streaks/flame";
import { getCurrentUser } from "@/features/auth/current-user";
import type { Relation } from "@/features/people/friend-requests";
import type { GroupSummary } from "@/features/people/groups";
import { isUuid } from "@/lib/ids";
import { describeMonthOf, getRevealTimes } from "@/features/reveal/times";
import { getMyGroupStreaks, getStreaks } from "@/features/streaks/streaks";
import { GridCounts, gridCountsLabel } from "@/features/posts/grid-counts";
import { getPostCounts } from "@/features/posts/load-post-counts";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Profile" };

// A profile: "← Back" to where you came from, the person's name, the groups
// you share, and a grid of their revealed picks, newest first. Your own
// profile also has Settings and Log out; a friend's has "Remove friend"; a
// group-mate's has "Add friend" (or the friend request between you). Each
// cover shows its likes, listens and comments along the bottom, and a gold
// record in its corner if anyone gave it theirs. The
// database only shows profiles of people you're connected to (friends, or in
// a group with you). Anyone else's has only their name, photo, mutual friends
// and "Add friend" (StrangerProfile).
export default function ProfilePage({ params }: PageProps<"/people/[id]">) {
  return (
    <>
      <PullToRefresh />
      <BackLink fallbackLabel="People" />
      <Suspense fallback={<ProfileSkeleton />}>
        {params.then(({ id }) => (
          <Profile id={id} />
        ))}
      </Suspense>
    </>
  );
}

async function Profile({ id }: { id: string }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!isUuid(id)) notFound();

  const { now } = await getRevealTimes();
  const supabase = await createClient();
  const isYou = id === user.id;
  // Their streak (none if you can't see their picks).
  const streaks = getStreaks([id]);
  const groupStreaks = getMyGroupStreaks();
  const [{ data: profile, error: profileError }, { picks, error, postCounts, goldenCounts }, { data: friendship }, { data: memberships }, { data: requests }] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("id, display_name, avatar_url, created_at")
        .eq("id", id)
        .maybeSingle(),
      // Revealed picks only (even on your own profile; your upcoming pick is on Home).
      supabase
        .from("picks")
        .select("id, reveal_at, track_name, artist_name, album_art_url")
        .eq("user_id", id)
        .lte("reveal_at", new Date(now).toISOString())
        .order("reveal_at", { ascending: false })
        // Then each one's likes, listens and comments (everyone's totals,
        // numbers only), without waiting for the rest of the page's data.
        // And its golden records, from the first week that has them.
        .then(async ({ data, error }) => {
          const picks = data ?? [];
          const golden = picks.filter((pick) => hasGoldenRecords(Date.parse(pick.reveal_at)));
          const [postCounts, goldenCounts] = await Promise.all([
            getPostCounts(picks.map((pick) => pick.id)),
            getGoldenRecordCounts(golden.map((pick) => pick.id)),
          ]);
          return { picks: data, error, postCounts, goldenCounts };
        }),
      supabase
        .from("friendships")
        .select("friend_id")
        .eq("user_id", user.id)
        .eq("friend_id", id)
        .maybeSingle(),
      // Their groups that you can see: exactly the groups you share.
      isYou
        ? Promise.resolve({ data: [] })
        : supabase.from("group_members").select("group:groups(id, name, colour)").eq("user_id", id),
      // A friend request between you, either way (the database shows you
      // only requests you've sent or been sent).
      isYou
        ? Promise.resolve({ data: [] })
        : supabase.from("friend_requests").select("from_id").or(`from_id.eq.${id},to_id.eq.${id}`),
    ]);
  if (profileError) {
    console.error("Loading a profile failed:", profileError.code, profileError.message);
    return <ProfileNotLoaded />;
  }
  if (!profile && !isYou) return <StrangerProfile id={id} />;
  if (!profile) notFound();
  if (error) console.error("Loading a profile's picks failed:", error.code, error.message);

  const count = picks?.length ?? 0;
  const isFriend = Boolean(friendship);
  const relation: Relation = isFriend
    ? "friend"
    : requests?.some((request) => request.from_id === id)
      ? "received"
      : requests?.length
        ? "sent"
        : "none";
  const streakOfGroup = await groupStreaks;
  const sharedGroups: GroupSummary[] = (memberships ?? [])
    .flatMap(({ group }) => (group ? [{ ...group, streak: streakOfGroup.get(group.id) }] : []))
    .sort((one, other) => one.name.localeCompare(other.name, "en-GB"));
  const groupNames = sharedGroups.map((group) => group.name).join(" and ");

  return (
    <>
      {/* The "dusk sky" behind the profile. */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 bg-sky" />
      <section className="flex flex-col items-center pt-2 text-center">
        <span className="rounded-full border-2 border-lilac p-1">
          <Avatar name={profile.display_name} photo={profile.avatar_url} size="lg" />
        </span>
        <h1 className="mt-4 flex items-center gap-2 text-2xl font-semibold tracking-[-0.3px]">
          {profile.display_name}
          <StreakFlame weeks={(await streaks).get(id)} size="md" />
          {isYou && <YouPill className="" />}
        </h1>
        <p className="mt-1 text-sm text-text-muted">
          Joined {describeMonthOf(Date.parse(profile.created_at))} ·{" "}
          {count === 1 ? "1 pick" : `${count} picks`}
        </p>
        {sharedGroups.length > 0 && (
          <div className="mt-3 flex flex-wrap justify-center gap-1.5">
            <GroupTags groups={sharedGroups} />
          </div>
        )}
        {/* "✓ Friends", like Instagram's "Following": tap it to remove them. */}
        {isFriend && (
          <div className="mt-4">
            <ConfirmButton
              variant="friends"
              action={removeFriend}
              fields={{ friendId: profile.id }}
              title={`Remove ${profile.display_name} as a friend?`}
              message={
                sharedGroups.length > 0
                  ? `You’ll still see each other’s songs through ${groupNames}.`
                  : "You’ll stop seeing each other’s songs."
              }
              confirmLabel="Remove friend"
            >
              Friends
            </ConfirmButton>
          </div>
        )}
        {!isYou && !isFriend && (
          <div className="mt-4 flex flex-col items-center gap-2">
            {relation === "received" && (
              <p className="text-sm text-text-2">{profile.display_name} wants to be friends.</p>
            )}
            <FriendButtons
              key={relation}
              personId={profile.id}
              name={profile.display_name}
              relation={relation}
              size="large"
            />
          </div>
        )}
        {isYou && (
          <div className="mt-5 flex w-full gap-3">
            <Link
              href="/settings"
              className={`flex-1 ${SECONDARY_BUTTON}`}
            >
              Settings
            </Link>
            <form action={logOut} className="flex-1">
              <button
                type="submit"
                className={`w-full ${SECONDARY_BUTTON}`}
              >
                Log out
              </button>
            </form>
          </div>
        )}
      </section>

      <h2 className={`mt-8 mb-3 ${CAPS_LABEL}`}>
        {isYou ? "Your picks" : "Picks"}
      </h2>
      {count === 0 ? (
        <Card>
          <p className="text-text-muted">
            {isYou
              ? "Your picks will appear here after each reveal."
              : `${profile.display_name} hasn’t had a pick revealed yet.`}
          </p>
        </Card>
      ) : (
        <ul className="grid grid-cols-3 gap-1.5">
          {picks?.map((pick, index) => {
            const counts = postCounts.get(pick.id);
            const golden = goldenCounts.get(pick.id);
            const countsLabel = [gridCountsLabel(counts), goldenRecordsLabel(golden ?? 0)].filter(Boolean).join(", ");
            return (
              <li key={pick.id}>
                <Link
                  href={`/posts/${pick.id}`}
                  className="relative block overflow-hidden rounded-[10px] bg-surface-raised transition hover:opacity-85"
                >
                  {pick.album_art_url ? (
                    <Image
                      src={pick.album_art_url}
                      alt=""
                      width={256}
                      height={256}
                      sizes="(max-width: 448px) 33vw, 140px"
                      // The first two rows are on screen straight away (and often
                      // the biggest thing there), so don't wait to load them.
                      loading={index < 6 ? "eager" : "lazy"}
                      className="aspect-square w-full object-cover"
                    />
                  ) : (
                    <div className="aspect-square w-full" />
                  )}
                  {/* When it was revealed, e.g. "29 Nov". */}
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 left-1.5 rounded-full bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-text backdrop-blur-sm"
                  >
                    {describeShortDate(Date.parse(pick.reveal_at), REVEAL_SCHEDULE.timeZone)}
                  </span>
                  <GoldenGridBadge count={golden} />
                  <GridCounts counts={counts} />
                  <span className="sr-only">
                    {pick.track_name} by {pick.artist_name}
                    {countsLabel && `, ${countsLabel}`}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function ProfileSkeleton() {
  return (
    <div className="flex flex-col items-center pt-2 motion-safe:animate-pulse">
      <p className="sr-only">Loading the profile…</p>
      <div aria-hidden="true" className="size-24 rounded-full bg-surface-raised" />
      <div aria-hidden="true" className="mt-4 h-7 w-40 rounded-full bg-surface-raised" />
      <div aria-hidden="true" className="mt-2 h-4 w-48 rounded-full bg-surface-raised" />
      <div aria-hidden="true" className="mt-10 grid w-full grid-cols-3 gap-1.5">
        {[0, 1, 2].map((key) => (
          <div key={key} className="aspect-square rounded-xl bg-surface-raised" />
        ))}
      </div>
    </div>
  );
}
