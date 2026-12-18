// Retract a published post from its channel: deleteMessage for every message
// it occupies — one, or the whole album — and reset to DRAFT. Whatever Telegram
// would not delete stays on the row, so the operator sees it and can retry.

import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import { tgJson, type TgResponse } from "@/lib/telegram/client";
import { mapTelegramError } from "@/lib/telegram/errors";
import { decryptToken } from "@/lib/crypto";

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = BigInt((await ctx.params).id);

  const post = await prisma.post.findUnique({ where: { id }, include: { channel: true } });
  if (!post || post.deletedAt) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  if (user.role !== "ADMIN" && post.authorId !== BigInt(user.sub)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  if (post.telegramMessageIds.length === 0) {
    return NextResponse.json({ error: "未发布，无法撤回" }, { status: 400 });
  }
  if (!post.channel) {
    return NextResponse.json({ error: "未绑定频道" }, { status: 400 });
  }

  const token = decryptToken(post.channel.botTokenEnc);
  const chatId = post.channel.chatId;
  const remaining: bigint[] = [];
  const failures: string[] = [];
  let unreachable = false;
  for (const messageId of post.telegramMessageIds) {
    try {
      const res: TgResponse<true> = await tgJson(token, "deleteMessage", {
        chat_id: chatId,
        message_id: Number(messageId),
      });
      if (res.ok) continue;
      // Already gone — deleted by hand, or by an earlier retract that stopped half-way.
      if ((res.description ?? "").toLowerCase().includes("message to delete not found")) continue;
      remaining.push(messageId);
      failures.push(`消息 ${messageId}：${mapTelegramError(res).message}`);
    } catch {
      remaining.push(messageId);
      failures.push(`消息 ${messageId}：网络异常，无法连接 Telegram`);
      unreachable = true;
    }
  }

  if (remaining.length > 0) {
    await prisma.post.update({ where: { id }, data: { telegramMessageIds: remaining } });
    await prisma.postLog.create({
      data: { postId: id, action: "RETRACT", outcome: "FAILURE", errorMessage: failures.join("；") },
    });
    return NextResponse.json(
      { error: `撤回未完成：${failures.join("；")}` },
      { status: unreachable ? 502 : 400 },
    );
  }

  await prisma.post.update({
    where: { id },
    data: { status: "DRAFT", telegramMessageIds: [], publishedAt: null },
  });
  await prisma.postLog.create({
    data: { postId: id, action: "RETRACT", outcome: "SUCCESS" },
  });

  return NextResponse.json({ ok: true });
}
