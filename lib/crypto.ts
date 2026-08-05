// AES-256-GCM for the bot token at rest. Stores iv(12) || tag(16) || ciphertext
// as a single buffer (Prisma Bytes). Server-only (node:crypto).

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGO = "aes-256-gcm";
const IV_LEN = 12;
const TAG_LEN = 16;

function key(): Buffer {
  const raw = process.env.ENCRYPTION_KEY;
  if (!raw) throw new Error("ENCRYPTION_KEY missing");
  const buf = Buffer.from(raw, "hex");
  if (buf.length !== 32) {
    throw new Error("ENCRYPTION_KEY must be 32 bytes (64 hex chars)");
  }
  return buf;
}

// Returns a plain ArrayBuffer-backed Uint8Array (Prisma's Bytes input requires
// Uint8Array<ArrayBuffer>, not the SharedArrayBuffer-tolerant Buffer<ArrayBufferLike>).
export function encryptToken(plain: string) {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv(ALGO, key(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const combined = Buffer.concat([iv, tag, enc]);
  const copy = new Uint8Array(new ArrayBuffer(combined.length));
  copy.set(combined);
  return copy;
}

export function decryptToken(stored: Uint8Array): string {
  const iv = stored.subarray(0, IV_LEN);
  const tag = stored.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const enc = stored.subarray(IV_LEN + TAG_LEN);
  const decipher = createDecipheriv(ALGO, key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
}
