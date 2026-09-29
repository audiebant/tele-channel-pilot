// Password login: POST {username, password} → session cookie. The route is in
// proxy.ts PUBLIC_PATHS (it must run BEFORE any session exists). Failure
// accounting is per normalized username (attempt-limiter); unknown usernames
// and wrong passwords both burn one scrypt derivation against a real or dummy
// hash so response timing doesn't reveal whether the account exists.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { verifyPassword, hashPassword } from "@/lib/auth/password";
import { isLoginAllowed, recordLoginFailure, recordLoginSuccess } from "@/lib/auth/attempt-limiter";
import { createSessionCookie } from "@/lib/auth/session";

const Body = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, "用户名至少 3 个字符")
    .max(64)
    .regex(/^[a-z0-9_.-]+$/, "用户名只能包含小写字母、数字、_.-"),
  password: z.string().min(8, "密码至少 8 位").max(128),
});

// Lazily computed so cold start doesn't pay a scrypt tax; one derivation per
// process lifetime for the not-found path.
let DUMMY_HASH: string | null = null;

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "参数错误" },
      { status: 400 },
    );
  }
  const { username, password } = parsed.data;

  const limit = isLoginAllowed(username);
  if (limit.blocked) {
    return NextResponse.json(
      { error: "尝试次数过多，请稍后再试", retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  const user = await prisma.user.findUnique({ where: { username } });
  const stored = user?.passwordHash ?? null;

  DUMMY_HASH ??= await hashPassword("not-a-real-password");
  const ok = await verifyPassword(password, stored ?? DUMMY_HASH);

  if (!stored || !ok) {
    recordLoginFailure(username);
    return NextResponse.json({ error: "用户名或密码错误" }, { status: 401 });
  }

  recordLoginSuccess(username);
  await createSessionCookie({
    sub: String(user!.id), // User PK — same claim shape as the Telegram path
    role: user!.role,
    name: user!.name,
  });
  return NextResponse.json({ ok: true });
}

// Reads cookies + DB — never cached.
export const dynamic = "force-dynamic";
