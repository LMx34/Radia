import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { getFreshDeezerPreviewUrl } from "@/lib/music/providers/deezer";
import { startServerTiming } from "@/features/analytics/server-timing";

// A Deezer preview, e.g. /api/previews/deezer/3135556, used as an <audio> src.
// Deezer's preview addresses are signed and run out within a day or so, so a
// pick stores only the track's ID, and this route fetches a fresh address
// and sends the browser there.
//
// Logged-in people only. It only ever redirects to Deezer's own preview
// servers (getFreshDeezerPreviewUrl checks), so it can't be used to send
// people anywhere else.
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Please log in again." }, { status: 401 });
  }

  const { id } = await context.params;
  if (!/^\d{1,20}$/.test(id)) {
    return NextResponse.json({ error: "There’s no preview for this song." }, { status: 404 });
  }

  const finished = startServerTiming("deezer-preview-server");
  const preview = await getFreshDeezerPreviewUrl(id);
  await finished(Boolean(preview));
  if (!preview) {
    return NextResponse.json({ error: "There’s no preview for this song." }, { status: 404 });
  }

  return new Response(null, {
    status: 302,
    // The fresh address lasts well beyond 10 minutes, so the browser can
    // reuse it for replays without asking again.
    headers: { Location: preview, "Cache-Control": "private, max-age=600" },
  });
}
