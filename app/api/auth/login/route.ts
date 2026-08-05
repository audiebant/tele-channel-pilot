// Telegram Login Widget redirect target (GET ?id=..&auth_date=..&hash=..).
// Verifies the hash, enforces the whitelist, sets the session cookie, redirects.

import { type NextRequest } from "next/server";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { verifyTelegramAuth } from "@/lib/auth/telegram-verify";
import { getAuthToken } from "@/lib/telegram/config";
import { createSessionCookie } from "@/lib/auth/session";

function bail(code: string) {
  return redirect(`/login?error=${code}`);
}

export async function GET(req: NextRequest) {
  const data = Object.fromEntries(req.nextUrl.searchParams);

  const token = await getAuthToken();
  if (!token) return bail("notconfigured");

  const verified = verifyTelegramAuth(data, token);
  if (!verified.ok) return bail("invalid");

  const adminEnv = process.env.ADMIN_TELEGRAM_ID;
  const adminId = adminEnv ? BigInt(adminEnv) : null;

  const existing = await prisma.user.findUnique({
    where: { telegramId: verified.userId },
  });

  let user = existing;
  if (!user) {
    // Bootstrap: the configured admin may self-register on first login.
    if (adminId !== null && verified.userId === adminId) {
      const name =
        [data.first_name, data.last_name].filter(Boolean).join(" ") ||
        data.username ||
        String(verified.userId);
      user = await prisma.user.create({
        data: { telegramId: verified.userId, name, role: "ADMIN" },
      });
    } else {
      return bail("notwhitelisted");
    }
  }

  await createSessionCookie({
    sub: String(user.id), // User PK; Post.authorId FK references this, NOT telegramId
    role: user.role,
    name: user.name,
  });
  redirect("/posts");
}

// Keep this route fully dynamic (reads cookies + DB).
export const dynamic = "force-dynamic";
