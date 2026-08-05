// Pure jose sign/verify — no next/headers, so it is safe to import from the
// Edge-runtime middleware. Session payload is intentionally tiny.

import { SignJWT, jwtVerify } from "jose";

const ALG = "HS256";
const ISSUER = "tele-channel-pilot";
const TTL_SEC = 60 * 60 * 12; // 12h

export type Role = "ADMIN" | "EDITOR";

export interface SessionPayload {
  sub: string; // User row PK (string) — Post.authorId FK references this
  role: Role;
  name: string;
}

function secret(): Uint8Array {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) {
    throw new Error("SESSION_SECRET missing or shorter than 32 characters");
  }
  return new TextEncoder().encode(s);
}

export async function signSession(p: SessionPayload): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + TTL_SEC;
  return new SignJWT({ role: p.role, name: p.name })
    .setProtectedHeader({ alg: ALG })
    .setSubject(p.sub)
    .setIssuedAt()
    .setExpirationTime(exp)
    .setIssuer(ISSUER)
    .sign(secret());
}

export async function verifyToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secret(), { issuer: ISSUER });
    if (
      typeof payload.sub !== "string" ||
      payload.role !== "ADMIN" && payload.role !== "EDITOR" ||
      typeof payload.name !== "string"
    ) {
      return null;
    }
    return { sub: payload.sub, role: payload.role, name: payload.name };
  } catch {
    return null;
  }
}
