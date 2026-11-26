import { Suspense } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { removeFriend } from "@/app/(app)/people/actions";
import { logOut } from "@/app/auth-actions";
import { Avatar } from "@/components/avatar";
import { BackLink } from "@/components/back-link";
import { Card } from "@/components/card";
import { GroupTags } from "@/components/group-tag";
import { ConfirmButton } from "@/components/people-forms";
import { getCurrentUser } from "@/lib/auth";
import type { GroupSummary } from "@/lib/groups";
import { isUuid } from "@/lib/ids";
import { describeMonthOf, getRevealTimes } from "@/lib/reveal";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Profile" };

// A profile: "← Back" to where you came from, the person's name, the groups
// you share, and a grid of their revealed picks, newest first. Your own
// profile also has Settings and Log out; a friend's has "Remove friend". The
// database only shows profiles of people you're connected to (friends, or in
// a group with you), so anyone else's is "not found".
export default function ProfilePage({ params }: PageProps<"/people/[id]">) {
  return (
    <>
      <BackLink />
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
  const [{ data: profile }, { data: picks, error }, { data: friendship }, { data: memberships }] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("id, display_name, avatar_url, created_at")
        .eq("id", id)
        .maybeSingle(),
      // Revealed picks only (even on your own profile; your upcoming pick is on Home).
      supabase
        .from("picks")
        .select("id, track_name, artist_name, album_art_url")
        .eq("user_id", id)
        .lte("reveal_at", new Date(now).toISOString())
        .order("reveal_at", { ascending: false }),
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
    ]);
  if (!profile) notFound();
  if (error) console.error("Loading a profile's picks failed:", error.code, error.message);

  const count = picks?.length ?? 0;
  const isFriend = Boolean(friendship);
  const sharedGroups: GroupSummary[] = (memberships ?? [])
    .flatMap(({ group }) => (group ? [group] : []))
    .sort((one, other) => one.name.localeCompare(other.name, "en-GB"));
  const groupNames = sharedGroups.map((group) => group.name).join(" and ");

  return (
    <>
      <section className="flex flex-col items-center pt-2 text-center">
        <Avatar name={profile.display_name} photo={profile.avatar_url} size="lg" />
        <h1 className="mt-4 flex items-center gap-2 text-2xl font-semibold">
          {profile.display_name}
          {isYou && (
            <span className="rounded-full bg-lilac/15 px-2 py-0.5 text-xs font-semibold text-lilac">
              You
            </span>
          )}
        </h1>
        <p className="mt-1 text-sm text-mist">
          Joined {describeMonthOf(Date.parse(profile.created_at))} ·{" "}
          {count === 1 ? "1 pick" : `${count} picks`}
        </p>
        {(isFriend || sharedGroups.length > 0) && (
          <div className="mt-3 flex flex-wrap justify-center gap-1.5">
            {isFriend && (
              <span className="rounded-full bg-lilac/15 px-2 py-0.5 text-xs font-semibold text-lilac">
                Friends
              </span>
            )}
            <GroupTags groups={sharedGroups} />
          </div>
        )}
        {isFriend && (
          <div className="mt-4">
            <ConfirmButton
              action={removeFriend}
              fields={{ friendId: profile.id }}
              question={
                sharedGroups.length > 0
                  ? `Remove ${profile.display_name} as a friend? You’ll still see each other’s songs through ${groupNames}.`
                  : `Remove ${profile.display_name} as a friend? You’ll stop seeing each other’s songs.`
              }
            >
              Remove friend
            </ConfirmButton>
          </div>
        )}
        {isYou && (
          <div className="mt-5 flex w-full gap-3">
            <Link
              href="/settings"
              className="flex-1 rounded-full border border-lilac/40 py-2.5 text-center font-semibold text-lilac transition hover:bg-lilac/10"
            >
              Settings
            </Link>
            <form action={logOut} className="flex-1">
              <button
                type="submit"
                className="w-full rounded-full border border-lilac/40 py-2.5 font-semibold text-lilac transition hover:bg-lilac/10"
              >
                Log out
              </button>
            </form>
          </div>
        )}
      </section>

      <h2 className="mt-8 mb-3 text-sm font-semibold tracking-wider text-mist uppercase">
        {isYou ? "Your picks" : "Picks"}
      </h2>
      {count === 0 ? (
        <Card>
          <p className="text-mist">
            {isYou
              ? "Your picks will appear here after each reveal."
              : `${profile.display_name} hasn’t had a pick revealed yet.`}
          </p>
        </Card>
      ) : (
        <ul className="grid grid-cols-3 gap-1.5">
          {picks?.map((pick, index) => (
            <li key={pick.id}>
              <Link
                href={`/posts/${pick.id}`}
                className="block overflow-hidden rounded-xl bg-grape transition hover:opacity-85"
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
                <span className="sr-only">
                  {pick.track_name} by {pick.artist_name}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function ProfileSkeleton() {
  return (
    <div className="flex flex-col items-center pt-2 motion-safe:animate-pulse">
      <p className="sr-only">Loading the profile…</p>
      <div aria-hidden="true" className="size-24 rounded-full bg-grape/60" />
      <div aria-hidden="true" className="mt-4 h-7 w-40 rounded-full bg-grape/60" />
      <div aria-hidden="true" className="mt-2 h-4 w-48 rounded-full bg-grape/40" />
      <div aria-hidden="true" className="mt-10 grid w-full grid-cols-3 gap-1.5">
        {[0, 1, 2].map((key) => (
          <div key={key} className="aspect-square rounded-xl bg-grape/40" />
        ))}
      </div>
    </div>
  );
}
