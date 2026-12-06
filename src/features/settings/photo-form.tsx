"use client";

import { startTransition, useActionState, useState, type ChangeEvent } from "react";
import { removePhoto, uploadPhoto, type PhotoFormState } from "@/features/settings/actions";
import { Avatar } from "@/components/avatar";

// Photos are cropped to a centred square this many pixels across.
const PHOTO_SIZE = 512;

// "Profile photo" in Settings: choose a photo (cropped and shrunk on this
// device before uploading) or remove it.
export function PhotoForm({ name, photo }: { name: string; photo: string | null }) {
  const [state, uploadAction, uploading] = useActionState<PhotoFormState, FormData>(uploadPhoto, {});
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = preparing || uploading;

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // so choosing the same photo again still works
    if (!file) return;
    setProblem(null);
    setPreparing(true);
    try {
      const square = await squarePhoto(file);
      const data = new FormData();
      data.append("photo", square, "photo.jpg");
      startTransition(() => uploadAction(data));
    } catch {
      setProblem("We couldn’t read that photo. Please try a different one.");
    } finally {
      setPreparing(false);
    }
  }

  const error = problem ?? (busy ? undefined : state.error);

  return (
    <div>
      <p className="text-sm font-medium text-text-2">Profile photo</p>
      <div className="mt-3 flex items-center gap-5">
        <Avatar name={name} photo={photo} size="lg" />
        <div className="flex flex-1 flex-col gap-2">
          <label
            className={`cursor-pointer rounded-full bg-lilac py-2.5 text-center font-semibold text-on-lilac transition focus-within:ring-2 focus-within:ring-lilac/60 hover:bg-lilac-hover ${busy ? "pointer-events-none opacity-60" : ""}`}
          >
            {busy ? "Uploading…" : photo ? "Change photo" : "Choose a photo"}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={choose}
              disabled={busy}
            />
          </label>
          {photo && (
            <form action={removePhoto}>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-full border border-line-strong py-2.5 font-medium text-text transition hover:bg-surface-raised disabled:opacity-60"
              >
                Remove
              </button>
            </form>
          )}
        </div>
      </div>
      <p aria-live="polite" className="mt-2 min-h-5 text-sm font-medium">
        {error ? (
          <span className="text-rose-tint-text">{error}</span>
        ) : state.saved && photo && !busy ? (
          <span className="text-emerald-300">Photo saved.</span>
        ) : null}
      </p>
    </div>
  );
}

// Crops the photo to a centred square and shrinks it to PHOTO_SIZE pixels,
// as a JPEG. Phone photos are several megabytes; this makes them about 50 KB.
async function squarePhoto(file: File): Promise<Blob> {
  const image = await createImageBitmap(file); // turns the right way up automatically
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = PHOTO_SIZE;
  canvas.height = PHOTO_SIZE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas");
  context.drawImage(
    image,
    (image.width - side) / 2,
    (image.height - side) / 2,
    side,
    side,
    0,
    0,
    PHOTO_SIZE,
    PHOTO_SIZE,
  );
  image.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No image"))), "image/jpeg", 0.85),
  );
}
