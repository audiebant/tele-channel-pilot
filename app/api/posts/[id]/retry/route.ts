// Manually retry publishing a FAILED post to its target channel.

import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import { publishPost } from "@/lib/telegram/publish";
import { settlePublish } from "@/lib/posts/settle";
import { claimForSend } from "@/lib/posts/status-gate";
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
  if (post.status !== "FAILED") {
    return NextResponse.json({ error: "仅失败的内容可重试" }, { status: 400 });
  }
  if (!post.channel) {
    return NextResponse.json({ error: "请先选择目标频道" }, { status: 400 });
  }
  if (!(await claimForSend(id))) {
    return NextResponse.json({ error: "帖子状态刚刚发生了变化，请刷新后重试" }, { status: 409 });
  }

  const outcome = await publishPost({
    contentJson: post.contentJson,
    mediaJson: post.mediaJson,
    buttonsJson: post.buttonsJson,
    chatId: post.channel.chatId,
    token: decryptToken(post.channel.botTokenEnc),
  });
  // Logged as RETRY, so the history tells a resend from the first publish.
  await settlePublish(id, outcome, post.channelId, "RETRY");

  if (outcome.ok) {
    return NextResponse.json({ ok: true, messageIds: outcome.messageIds });
  }
  return NextResponse.json(
    { error: outcome.error?.message ?? "重试失败" },
    { status: 400 },
  );
}
