import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Spotify tokens are stored encrypted (AES-256-GCM, under SPOTIFY_TOKEN_KEY),
// so a copy of the database alone can't use them. A sealed token is
// "v1.<nonce>.<ciphertext>.<tag>", each part base64url. Each seal uses a fresh
// 12-byte nonce. Anything that wasn't sealed with this key, or was changed,
// opens to null.

const VERSION = "v1";

function keyBytes(key: string): Buffer | null {
  const bytes = Buffer.from(key, "base64");
  return bytes.length === 32 ? bytes : null;
}

export function sealToken(token: string, key: string): string {
  const bytes = keyBytes(key);
  if (!bytes) throw new Error("SPOTIFY_TOKEN_KEY must be 32 bytes, base64-encoded.");
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", bytes, nonce);
  const sealed = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, nonce, sealed, tag].map((part) => (typeof part === "string" ? part : part.toString("base64url"))).join(".");
}

export function openToken(sealed: string, key: string): string | null {
  try {
    const bytes = keyBytes(key);
    const parts = sealed.split(".");
    if (!bytes || parts.length !== 4 || parts[0] !== VERSION) return null;
    const [nonce, data, tag] = parts.slice(1).map((part) => Buffer.from(part, "base64url"));
    if (nonce.length !== 12 || tag.length !== 16 || data.length === 0) return null;
    const decipher = createDecipheriv("aes-256-gcm", bytes, nonce);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
