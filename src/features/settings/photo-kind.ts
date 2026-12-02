// Works out a photo's type from the file's first bytes, rather than trusting
// what the browser says it is. Null if it isn't a JPEG, PNG or WebP image.
export function imageKind(bytes: Uint8Array): { type: string; extension: string } | null {
  const startsWith = (...values: number[]) => values.every((value, index) => bytes[index] === value);
  if (startsWith(0xff, 0xd8, 0xff)) return { type: "image/jpeg", extension: "jpg" };
  if (startsWith(0x89, 0x50, 0x4e, 0x47)) return { type: "image/png", extension: "png" };
  const webp = [0x57, 0x45, 0x42, 0x50].every((value, index) => bytes[8 + index] === value);
  if (startsWith(0x52, 0x49, 0x46, 0x46) && webp) return { type: "image/webp", extension: "webp" };
  return null;
}
