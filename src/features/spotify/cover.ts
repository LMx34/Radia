"use client";

import { COVER_MAX_BASE64, checkCover } from "@/features/spotify/save-week";

// "Turn into a playlist"'s cover, made in the browser: the chosen image (JPEG,
// PNG or WebP) cropped to its middle square and turned into a JPEG small
// enough for Spotify (at most 256 KB as base64), as plain base64 with no
// data: prefix. Null when the image can't be read. Without a chosen image,
// the cover is Radia's logo (the app icon), made the same way.

// Spotify shows covers at up to 640px; smaller tries come after.
const SIZES = [640, 480, 320];
const QUALITIES = [0.85, 0.7, 0.55, 0.4];
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];

// The default cover, shown in the sheet until another is chosen.
export const RADIA_LOGO_COVER = "/icon-512.png";

export async function radiaLogoCover(): Promise<string | null> {
  try {
    const response = await fetch(RADIA_LOGO_COVER);
    if (!response.ok) return null;
    return await coverFromFile(await response.blob());
  } catch {
    return null;
  }
}

export async function coverFromFile(file: Blob): Promise<string | null> {
  if (!ACCEPTED.includes(file.type)) return null;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    if (side === 0) return null;
    const sx = (bitmap.width - side) / 2;
    const sy = (bitmap.height - side) / 2;
    for (const size of SIZES) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.min(size, side);
      canvas.height = canvas.width;
      const context = canvas.getContext("2d");
      if (!context) return null;
      // A PNG's see-through parts become the app's background, not black.
      context.fillStyle = "#121015"; // --color-bg (a canvas can't read the tokens)
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, sx, sy, side, side, 0, 0, canvas.width, canvas.height);
      for (const quality of QUALITIES) {
        const base64 = canvas.toDataURL("image/jpeg", quality).split(",")[1] ?? "";
        if (base64.length <= COVER_MAX_BASE64 && checkCover(base64)) return base64;
      }
    }
    return null;
  } finally {
    bitmap.close();
  }
}
