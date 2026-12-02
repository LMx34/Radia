"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/features/auth/current-user";
import { MAX_DISPLAY_NAME_LENGTH } from "@/features/auth/rules";
import { createClient } from "@/lib/supabase/server";

export type NameFormState = {
  error?: string;
  saved?: boolean;
  values?: { displayName: string };
};

// Changes your display name. The database only lets people change their own.
export async function updateDisplayName(
  _previous: NameFormState,
  formData: FormData,
): Promise<NameFormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const displayName = String(formData.get("displayName") ?? "").replace(/\s+/g, " ").trim();
  const values = { displayName };
  if (!displayName) {
    return { error: "Please enter your name.", values };
  }
  if (displayName.length > MAX_DISPLAY_NAME_LENGTH) {
    return {
      error: `Please keep your name to ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.`,
      values,
    };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({ display_name: displayName })
    .eq("id", user.id);
  if (error) {
    console.error("Changing a name failed:", error.code, error.message);
    return { error: "We couldn’t save your name. Please try again.", values };
  }

  refresh(); // so the new name (and initial) shows everywhere straight away
  return { saved: true, values };
}

export type PhotoFormState = { error?: string; saved?: boolean };

// The app shrinks photos to 512 x 512 before sending them, so real ones are
// tiny; this is just a safety limit (the storage bucket has the same one).
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

// Saves a new profile photo: stores it in your own folder, points your
// profile at it, then deletes your previous photo.
export async function uploadPhoto(
  _previous: PhotoFormState,
  formData: FormData,
): Promise<PhotoFormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const file = formData.get("photo");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Please choose a photo." };
  }
  if (file.size > MAX_PHOTO_BYTES) {
    return { error: "That photo is too big. Please choose a smaller one." };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = imageKind(bytes);
  if (!kind) {
    return { error: "That doesn’t look like a photo. Please choose a JPEG, PNG or WebP image." };
  }

  const path = `${user.id}/${randomUUID()}.${kind.extension}`;
  const supabase = await createClient();
  const photos = supabase.storage.from("avatars");
  const { error: uploadError } = await photos.upload(path, bytes, { contentType: kind.type });
  if (uploadError) {
    console.error("Uploading a photo failed:", uploadError.message);
    return { error: "We couldn’t upload your photo. Please try again." };
  }
  const { error: profileError } = await supabase
    .from("profiles")
    .update({ avatar_url: path })
    .eq("id", user.id);
  if (profileError) {
    await photos.remove([path]);
    console.error("Saving a photo failed:", profileError.code, profileError.message);
    return { error: "We couldn’t save your photo. Please try again." };
  }
  if (user.photo) await photos.remove([user.photo]);

  refresh();
  return { saved: true };
}

// Removes your profile photo, so your initial shows again.
export async function removePhoto(): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.photo) return;

  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update({ avatar_url: null }).eq("id", user.id);
  if (error) {
    console.error("Removing a photo failed:", error.code, error.message);
    return;
  }
  await supabase.storage.from("avatars").remove([user.photo]);
  refresh();
}

// Works out the image type from the file's first bytes, rather than trusting
// what the browser says it is.
function imageKind(bytes: Uint8Array) {
  const startsWith = (...values: number[]) => values.every((value, index) => bytes[index] === value);
  if (startsWith(0xff, 0xd8, 0xff)) return { type: "image/jpeg", extension: "jpg" };
  if (startsWith(0x89, 0x50, 0x4e, 0x47)) return { type: "image/png", extension: "png" };
  const webp = [0x57, 0x45, 0x42, 0x50].every((value, index) => bytes[8 + index] === value);
  if (startsWith(0x52, 0x49, 0x46, 0x46) && webp) return { type: "image/webp", extension: "webp" };
  return null;
}
