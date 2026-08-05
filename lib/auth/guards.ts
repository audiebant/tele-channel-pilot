// Route-handler authorization helpers. Returns null instead of throwing so the
// caller can produce the right JSON error response. Middleware does coarse
// gating; these do the fine, per-request identity check (re-verifying the JWT).

import { currentUser, type SessionPayload } from "@/lib/auth/session";

export async function requireUser(): Promise<SessionPayload | null> {
  return currentUser();
}

export async function requireAdmin(): Promise<SessionPayload | null> {
  const u = await currentUser();
  if (!u || u.role !== "ADMIN") return null;
  return u;
}
