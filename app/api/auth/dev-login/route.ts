// DEV-ONLY login bypass. Telegram's Login Widget rejects the localhost origin,
// which makes local dev painful. Visiting this route mints an ADMIN session for
// ADMIN_TELEGRAM_ID without the Telegram hash check.
//
// Double-gated so it can NEVER run in a real deploy:
//   1. NODE_ENV !== "production"  (npm run dev only; `next start`/Docker = production)
//   2. ALLOW_DEV_LOGIN === "true" (explicit opt-in env flag, off by default)

import { NextResponse, type NextRequest } from "next/server";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { createSessionCookie } from "@/lib/auth/session";

export async function GET(_req: NextRequest) {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.ALLOW_DEV_LOGIN !== "true"
  ) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const adminEnv = process.env.ADMIN_TELEGRAM_ID;
  if (!adminEnv) {
    return new NextResponse("ADMIN_TELEGRAM_ID not configured", { status: 500 });
  }

  const telegramId = BigInt(adminEnv);
  const name = process.env.DEV_LOGIN_NAME ?? "Dev Admin";
  const user = await prisma.user.upsert({
    where: { telegramId },
    create: { telegramId, name, role: "ADMIN" },
    update: { role: "ADMIN" },
  });

  await createSessionCookie({
    sub: String(user.id),
    role: user.role,
    name: user.name,
  });
  redirect("/posts");
}
