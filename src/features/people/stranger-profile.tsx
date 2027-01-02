import { notFound } from "next/navigation";
import { Avatar } from "@/components/avatar";
import { Card } from "@/components/card";
import { FriendButtons } from "@/features/people/friend-buttons";
import { isRelation } from "@/features/people/friend-requests";
import { mutualFriendsLine } from "@/features/people/mutual-friends";
import { callRpc, orElse } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";

// The profile of someone you're not connected to, reached from their name on a
// friend's post: their name, photo, the friends you have in common, and the
// friend-request buttons. Nothing else about them, as the database gives
// nothing else. "Not found" for anyone it doesn't know.
export async function StrangerProfile({ id }: { id: string }) {
  const db = await createClient();
  const [cards, mutual] = await Promise.all([
    callRpc(db, "people_cards", { person_ids: [id] }).catch(orElse(null)),
    callRpc(db, "mutual_friends", { p_person_id: id }).catch(orElse(null)),
  ]);
  if (!cards) return <ProfileNotLoaded />;
  const [card] = cards;
  if (!card) notFound();
  const { person_name: name, person_photo: photo } = card;
  const friends = mutual ?? [];
  const line = mutualFriendsLine(friends.map((friend) => friend.person_name));
  const relation = isRelation(card.relation) ? card.relation : "none";

  return (
    <>
      {/* The "dusk sky" behind the profile. */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 bg-sky" />
      <section className="flex flex-col items-center pt-2 text-center">
        <span className="rounded-full border-2 border-lilac p-1">
          <Avatar name={name} photo={photo} size="lg" />
        </span>
        <h1 className="mt-4 text-2xl font-semibold tracking-[-0.3px] break-words">{name}</h1>
        {line && (
          <p className="mt-2 flex items-center justify-center gap-2 text-sm text-text-2">
            <span className="flex shrink-0 -space-x-1.5">
              {friends.slice(0, 3).map((friend) => (
                <span key={friend.person_id} className="rounded-full ring-2 ring-bg">
                  <Avatar name={friend.person_name} photo={friend.person_photo} size="xs" />
                </span>
              ))}
            </span>
            <span className="min-w-0 break-words">{line}</span>
          </p>
        )}
        <div className="mt-4 flex flex-col items-center gap-2">
          {relation === "received" && <p className="text-sm text-text-2">{name} wants to be friends.</p>}
          <FriendButtons key={relation} personId={id} name={name} relation={relation} size="large" />
        </div>
        <p className="mt-6 text-sm text-text-muted">You’ll see each other’s songs once you’re friends.</p>
      </section>
    </>
  );
}

// When it can't be told who someone is, which isn't the same as "not found".
export function ProfileNotLoaded() {
  return (
    <Card>
      <p className="text-rose-tint-text">We couldn’t load this profile. Please refresh the page.</p>
    </Card>
  );
}
