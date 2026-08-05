// Bot + channel binding. Validates the token (getMe) and the channel (getChat),
// encrypts the token at rest, and never returns it. Binding errors are stored
// on BotConfig.lastError and mapped to actionable messages via errors.ts.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  tgJson,
  type TgChat,
  type TgUser,
  type TgResponse,
} from "@/lib/telegram/client";
import { encryptToken } from "@/lib/crypto";
import { mapTelegramError, mapNetworkError } from "@/lib/telegram/errors";
import { requireAdmin } from "@/lib/auth/guards";

export async function GET() {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const cfg = await prisma.botConfig.findUnique({ where: { id: 1 } });
  if (!cfg) return NextResponse.json({ configured: false });
  // Token is never returned.
  return NextResponse.json({
    configured: true,
    chatId: cfg.chatId,
    channelTitle: cfg.channelTitle,
    chatType: cfg.chatType,
    memberCount: cfg.memberCount,
    verifiedStatus: cfg.verifiedStatus,
    lastError: cfg.lastError,
    updatedAt: cfg.updatedAt,
  });
}

const Body = z.object({
  token: z.string().min(5),
  chatId: z.string().min(1),
});

export async function POST(req: NextRequest) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "参数错误：需要 token 与 chatId" }, { status: 400 });
  }
  const { token, chatId } = parsed.data;

  // 1. Validate the token.
  let me: TgResponse<TgUser>;
  try {
    me = await tgJson<TgUser>(token, "getMe", {});
  } catch {
    return await failInvalid(token, chatId, mapNetworkError().message);
  }
  if (!me.ok) return await failInvalid(token, chatId, mapTelegramError(me).message);

  // 2. Validate the channel.
  let chat: TgResponse<TgChat>;
  try {
    chat = await tgJson<TgChat>(token, "getChat", { chat_id: chatId });
  } catch {
    return await failInvalid(token, chatId, mapNetworkError().message);
  }
  if (!chat.ok) return await failInvalid(token, chatId, mapTelegramError(chat).message);

  // 3. Member count (best-effort, non-fatal).
  let memberCount: number | null = null;
  try {
    const mc = await tgJson<number>(token, "getChatMemberCount", { chat_id: chatId });
    if (mc.ok) memberCount = mc.result;
  } catch {
    // ignore
  }

  await prisma.botConfig.upsert({
    where: { id: 1 },
    create: {
      id: 1,
      botTokenEnc: encryptToken(token),
      chatId,
      channelTitle: chat.result.title ?? null,
      chatType: chat.result.type,
      memberCount,
      verifiedStatus: "VALID",
      lastError: null,
    },
    update: {
      botTokenEnc: encryptToken(token),
      chatId,
      channelTitle: chat.result.title ?? null,
      chatType: chat.result.type,
      memberCount,
      verifiedStatus: "VALID",
      lastError: null,
    },
  });

  return NextResponse.json({
    ok: true,
    channelTitle: chat.result.title ?? null,
    chatType: chat.result.type,
    memberCount,
  });
}

async function failInvalid(token: string, chatId: string, message: string) {
  await prisma.botConfig.upsert({
    where: { id: 1 },
    create: {
      id: 1,
      botTokenEnc: encryptToken(token),
      chatId,
      verifiedStatus: "INVALID",
      lastError: message,
    },
    update: {
      verifiedStatus: "INVALID",
      lastError: message,
      botTokenEnc: encryptToken(token),
      chatId,
    },
  });
  return NextResponse.json({ error: message }, { status: 400 });
}
