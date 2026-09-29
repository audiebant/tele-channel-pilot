// Username/password hashing for the password-login flow (node:crypto scrypt,
// zero new dependencies). The stored string is self-describing —
// "scrypt$N$r$p$saltB64$hashB64" — so verifyPassword reads the params back and
// future cost bumps stay backward compatible. Async scrypt on purpose: a
// ~50ms synchronous derivation would stall every concurrent request.
// maxmem must be explicit: at N=2^15 the 128·N·r working set is exactly 32 MiB,
// which collides with Node's default scrypt memory cap.

import { promisify } from "node:util";
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";

const scrypt = promisify(scryptCb) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

const DEFAULT_PARAMS = { N: 32768, r: 8, p: 1 }; // 32 MiB working set
const SALT_LEN = 16;
const MAXMEM = 64 * 1024 * 1024;

/** Shared by account creation and login so the identifier space is canonical. */
export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export async function hashPassword(
  password: string,
  params: { N: number; r: number; p: number } = DEFAULT_PARAMS,
): Promise<string> {
  const salt = randomBytes(SALT_LEN);
  const key = await scrypt(password, salt, 64, { ...params, maxmem: MAXMEM });
  const { N, r, p } = params;
  return `scrypt$${N}$${r}$${p}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p) || N <= 0 || r <= 0 || p <= 0) {
    return false;
  }
  // Derive with the stored length so lengths match by construction; the guard
  // below still protects against tampered/silly stored values.
  const expected = Buffer.from(parts[5], "base64");
  const salt = Buffer.from(parts[4], "base64");
  if (salt.length === 0 || expected.length === 0 || expected.length > 1024) return false;
  try {
    const key = await scrypt(password, salt, expected.length, { N, r, p, maxmem: MAXMEM });
    return key.length === expected.length && timingSafeEqual(key, expected);
  } catch {
    return false; // e.g. absurd N·r product exceeding maxmem
  }
}
