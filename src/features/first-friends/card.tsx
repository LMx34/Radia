import { cookies } from "next/headers";
import { FirstFriendsFrame } from "@/features/first-friends/frame";
import { JoinGroupToggle } from "@/features/people/forms";
import { PeopleSearch } from "@/features/people/search";
import { QrCode } from "@/features/codes/qr-code";
import { ShareLinkButton } from "@/features/codes/share-link";
import { getCurrentUser } from "@/features/auth/current-user";
import { codePath, formatCode } from "@/features/codes/codes";
import { FIRST_FRIENDS_HIDDEN_COOKIE } from "@/features/first-friends/cookie";
import { getSiteOrigin } from "@/features/codes/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// "Add your first friends": a friendly card on the Feed and Home for someone
// with no connections yet apart from the owner account (no other friends,
// no groups). It has their QR code and "Share link", the name search, and
// "Join a group with a code". It goes away by itself once they have another
// friend or a group, and they can hide it (✕), which lasts on that device.
// If anything goes wrong working it out, it quietly stays away.
export async function FirstFriends({ className }: { className?: string }) {
  const user = await getCurrentUser();
  if (!user) return null;
  if ((await cookies()).has(FIRST_FRIENDS_HIDDEN_COOKIE)) return null;

  const supabase = await createClient();
  const [settings, friends, groups, code, origin] = await Promise.all([
    // Who the owner is (only the server can read the settings).
    createAdminClient().from("app_settings").select("owner_id").maybeSingle(),
    supabase.from("friendships").select("friend_id").eq("user_id", user.id),
    supabase.from("group_members").select("group_id", { count: "exact", head: true }).eq("user_id", user.id),
    supabase.from("personal_codes").select("code").eq("user_id", user.id).maybeSingle(),
    getSiteOrigin(),
  ]);
  if (settings.error || friends.error || groups.error) return null;
  const ownerId = settings.data?.owner_id ?? null;
  const otherFriends = (friends.data ?? []).filter((row) => row.friend_id !== ownerId);
  if (otherFriends.length > 0 || (groups.count ?? 0) > 0) return null;

  const myCode = code.data?.code;
  const link = myCode ? origin + codePath("person", myCode) : null;

  return (
    <FirstFriendsFrame className={className}>
      <h2 className="pr-8 text-lg font-semibold">Add your first friends</h2>
      <p className="mt-1 text-sm text-balance text-mist">
        Radia’s better with friends: you’ll see each other’s songs at every Sunday reveal.
      </p>

      {myCode && link && (
        <div className="mt-4 flex items-center gap-4 rounded-2xl border border-lilac/15 bg-night/40 p-3">
          <div className="shrink-0 rounded-2xl bg-white p-1.5 shadow-lg shadow-black/30">
            <QrCode value={link} label={`QR code for ${formatCode(myCode)}`} className="size-24" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-wide text-mist uppercase">Your code</p>
            <p className="font-mono text-lg font-semibold tracking-wider text-white" data-code={myCode}>
              {formatCode(myCode)}
            </p>
            <p className="text-xs text-balance text-mist">Friends scan it, or open your link, to add you.</p>
            <div className="mt-2">
              <ShareLinkButton
                url={link}
                title="Add me on Radia"
                text="Add me on Radia: we each pick one song, revealed every Sunday."
              />
            </div>
          </div>
        </div>
      )}

      <div className="mt-5">
        <PeopleSearch />
      </div>

      <div className="mt-4">
        <JoinGroupToggle />
      </div>
    </FirstFriendsFrame>
  );
}
