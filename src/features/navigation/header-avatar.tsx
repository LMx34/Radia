import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { getCurrentUser } from "@/features/auth/current-user";

// Your avatar in the top-right corner, opening your profile: 36px on most
// pages, 48px in Home's header beside the Midweek Mix CD.
export async function HeaderAvatar({ size = "header" }: { size?: "header" | "homeHeader" }) {
  const user = await getCurrentUser();
  if (!user) return null;
  return (
    <Link
      href={`/people/${user.id}`}
      aria-label="Your profile"
      className="block rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac"
    >
      <Avatar name={user.displayName} photo={user.photo} size={size} own />
    </Link>
  );
}
