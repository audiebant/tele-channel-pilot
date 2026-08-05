// Manually retry publishing a FAILED post.

import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import { getSendToken, getChatId } from "@/lib/telegram/config";
import { publishPost } from "@/lib/telegram/publish";
import { settlePublish } from "@/lib/posts/settle";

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
  if (post.status !== "FAILED") {
    return NextResponse.json({ error: "仅失败的内容可重试" }, { status: 400 });
  }

  const token = await getSendToken();
  const chatId = await getChatId();
  if (!token || !chatId) {
    return NextResponse.json(
      { error: "尚未绑定 Bot 与频道，请先在 /settings/bot 配置。" },
      { status: 400 },
    );
  }

  const outcome = await publishPost({
    contentJson: post.contentJson,
    mediaJson: post.mediaJson,
    buttonsJson: post.buttonsJson,
    chatId,
    token,
  });
  await settlePublish(id, outcome);

  if (outcome.ok) {
    return NextResponse.json({ ok: true, messageId: outcome.messageId });
  }
  return NextResponse.json(
    { error: outcome.error?.message ?? "重试失败" },
    { status: 400 },
  );
}
