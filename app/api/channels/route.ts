// Channel bindings (multi-channel): list + create/bind. Each row is a bot token
// + chat id. The token is AES-encrypted at rest and never returned.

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
  const channels = await prisma.botConfig.findMany({ orderBy: { createdAt: "asc" } });
  return NextResponse.json({
    channels: channels.map((c) => ({
      id: c.id,
      label: c.label,
      chatId: c.chatId,
      channelTitle: c.channelTitle,
      chatType: c.chatType,
      memberCount: c.memberCount,
      verifiedStatus: c.verifiedStatus,
      lastError: c.lastError,
    })),
  });
}

const Body = z.object({
  label: z.string().min(1).max(40),
  token: z.string().min(5),
  chatId: z.string().min(1),
});

export async function POST(req: NextRequest) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "参数错误：需要 label、token、chatId" }, { status: 400 });
  }
  const { label, token, chatId } = parsed.data;

  let me: TgResponse<TgUser>;
  try {
    me = await tgJson<TgUser>(token, "getMe", {});
  } catch {
    return NextResponse.json({ error: mapNetworkError().message }, { status: 400 });
  }
  if (!me.ok) return NextResponse.json({ error: mapTelegramError(me).message }, { status: 400 });

  let chat: TgResponse<TgChat>;
  try {
    chat = await tgJson<TgChat>(token, "getChat", { chat_id: chatId });
  } catch {
    return NextResponse.json({ error: mapNetworkError().message }, { status: 400 });
  }
  if (!chat.ok) return NextResponse.json({ error: mapTelegramError(chat).message }, { status: 400 });

  let memberCount: number | null = null;
  try {
    const mc = await tgJson<number>(token, "getChatMemberCount", { chat_id: chatId });
    if (mc.ok) memberCount = mc.result;
  } catch {
    // non-fatal
  }

  const created = await prisma.botConfig.create({
    data: {
      label,
      botTokenEnc: encryptToken(token),
      chatId,
      channelTitle: chat.result.title ?? null,
      chatType: chat.result.type,
      memberCount,
      verifiedStatus: "VALID",
    },
  });

  return NextResponse.json(
    {
      ok: true,
      id: created.id,
      label,
      channelTitle: created.channelTitle,
      chatType: created.chatType,
      memberCount,
    },
    { status: 201 },
  );
}
