import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { isUuid } from "@/lib/ids";
import { createClient } from "@/lib/supabase/server";

const FILE_NAME = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;
const CONTENT_TYPES = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;

// Profile photos, e.g. /api/avatars/<user id>/<file>.jpg, for signed-in people
// only. The photos bucket is private; this passes a photo on using the
// viewer's own login, so the storage rules still apply. Every upload gets a
// new file name, so browsers can keep a photo for good.
export async function GET(
  _request: NextRequest,
  context: RouteContext<"/api/avatars/[userId]/[file]">,
) {
  const { userId, file } = await context.params;
  const match = FILE_NAME.exec(file);
  if (!isUuid(userId) || !match) {
    return new Response("Not found", { status: 404 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return new Response("Please log in again.", { status: 401 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase.storage.from("avatars").download(`${userId}/${file}`);
  if (error || !data) {
    return new Response("Not found", { status: 404 });
  }

  return new Response(data, {
    headers: {
      "Content-Type": CONTENT_TYPES[match[1] as keyof typeof CONTENT_TYPES],
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
