// Retract a published post from the channel (deleteMessage) and reset it to DRAFT.
// Note: for an album (media group) only the first message is deleted — Telegram
// returns one message_id handle per sendMediaGroup.

import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import { getSendToken, getChatId } from "@/lib/telegram/config";
import { tgJson, type TgResponse } from "@/lib/telegram/client";
import { mapTelegramError } from "@/lib/telegram/errors";

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = BigInt((await ctx.params).id);

  const post = await prisma.post.findUnique({ where: { id } });
  if (!post || post.deletedAt) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  if (user.role !== "ADMIN" && post.authorId !== BigInt(user.sub)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  if (!post.telegramMessageId) {
    return NextResponse.json({ error: "未发布，无法撤回" }, { status: 400 });
  }

  const token = await getSendToken();
  const chatId = await getChatId();
  if (!token || !chatId) {
    return NextResponse.json({ error: "未绑定频道" }, { status: 400 });
  }

  const res: TgResponse<true> = await tgJson(token, "deleteMessage", {
    chat_id: chatId,
    message_id: Number(post.telegramMessageId),
  });
  if (!res.ok) {
    return NextResponse.json(
      { error: mapTelegramError(res).message },
      { status: 400 },
    );
  }

  await prisma.post.update({
    where: { id },
    data: { status: "DRAFT", telegramMessageId: null, publishedAt: null },
  });
  await prisma.postLog.create({
    data: { postId: id, action: "RETRACT", outcome: "SUCCESS" },
  });

  return NextResponse.json({ ok: true });
}
