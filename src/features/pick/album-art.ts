import "server-only";
import { mainColour } from "@/features/pick/album-colour";

// The main colour of an album cover (for the Feed's tints), as #rrggbb: it
// downloads the cover from Spotify's image server, shrinks it to 32×32 and
// finds its most common lively hue (see album-colour.ts). Null if the cover
// can't be fetched or read; the post then just has the normal background.
// The image library (sharp) is only loaded here, so even if it couldn't load
// on the server, saving a pick would still work, just without a colour.
// (scripts/maintenance/backfill-colours.mjs does the same for older picks.)
export async function findAlbumColour(coverUrl: string | null): Promise<string | null> {
  if (!coverUrl) return null;
  try {
    const response = await fetch(coverUrl, { signal: AbortSignal.timeout(4000) });
    if (!response.ok) return null;
    const { default: sharp } = await import("sharp");
    const { data, info } = await sharp(Buffer.from(await response.arrayBuffer()))
      .resize(32, 32, { fit: "cover" })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return mainColour(data, info.channels);
  } catch (error) {
    console.error("Working out an album colour failed:", error instanceof Error ? error.message : error);
    return null;
  }
}
