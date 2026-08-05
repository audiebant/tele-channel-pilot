// Cookie helpers for route handlers / server components. NOT importable from
// middleware (uses next/headers). The middleware uses lib/auth/jwt directly.

import { cookies } from "next/headers";
import {
  signSession,
  verifyToken,
  type SessionPayload,
} from "./jwt";

export type { SessionPayload } from "./jwt";

const COOKIE = "session";
const TTL_SEC = 60 * 60 * 12;

export async function createSessionCookie(p: SessionPayload): Promise<void> {
  const token = await signSession(p);
  const store = await cookies();
  store.set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: TTL_SEC,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE);
}

/** Current user from the session cookie, or null. Re-verifies the JWT each call. */
export async function currentUser(): Promise<SessionPayload | null> {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (!token) return null;
  return verifyToken(token);
}
