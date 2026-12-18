// Schedule a post: set status SCHEDULED + scheduledAt. The cron worker picks it up.
// DELETE takes a scheduled post back to DRAFT before it is sent.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import { sendRefusal, SENDABLE } from "@/lib/posts/status-gate";
import { formatInAppZ } from "@/lib/time";
import { buildSendDescriptor, type MediaRef, type ButtonDef } from "@/lib/telegram/payload";
import type { TiptapDoc } from "@/lib/telegram/html-serializer";

const Body = z.object({ scheduledAt: z.string().min(1) });

async function loadSendable(ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return { error: NextResponse.json({ error: "unauthorized" }, { status: 401 }) };
  const id = BigInt((await ctx.params).id);

  const post = await prisma.post.findUnique({ where: { id } });
  if (!post || post.deletedAt) {
    return { error: NextResponse.json({ error: "not found" }, { status: 404 }) };
  }
  if (user.role !== "ADMIN" && post.authorId !== BigInt(user.sub)) {
    return { error: NextResponse.json({ error: "forbidden" }, { status: 403 }) };
  }
  const refusal = sendRefusal(post.status);
  if (refusal) {
    return { error: NextResponse.json({ error: refusal }, { status: 409 }) };
  }
  return { id, post };
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const loaded = await loadSendable(ctx);
  if ("error" in loaded) return loaded.error;
  const { id } = loaded;

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "需要 scheduledAt" }, { status: 400 });
  }
  const at = new Date(parsed.data.scheduledAt);
  if (isNaN(at.getTime())) {
    return NextResponse.json({ error: "时间格式错误" }, { status: 400 });
  }

  // The same check a publish would run: a scheduled post that cannot be sent has nothing to wait for.
  const built = buildSendDescriptor({
    doc: loaded.post.contentJson as unknown as TiptapDoc,
    media: (loaded.post.mediaJson as unknown as MediaRef[]) ?? [],
    buttons: (loaded.post.buttonsJson ?? null) as unknown as ButtonDef[][] | null,
    chatId: "", // not part of the verdict; the publish resolves it from the post's channel
  });
  if (!built.ok) {
    return NextResponse.json({ error: built.message }, { status: 400 });
  }

  // Conditional on the status read above, so a send that started in between is not overwritten.
  const { count } = await prisma.post.updateMany({
    where: { id, status: { in: [...SENDABLE] }, deletedAt: null },
    data: { status: "SCHEDULED", scheduledAt: at },
  });
  if (count !== 1) {
    return NextResponse.json({ error: "帖子状态刚刚发生了变化，请刷新后重试" }, { status: 409 });
  }
  await prisma.postLog.create({
    data: { postId: id, action: "SCHEDULE", outcome: "SUCCESS", errorMessage: at.toISOString() },
  });

  return NextResponse.json({ ok: true, scheduledAt: at.toISOString() });
}

/** Cancel a schedule: back to DRAFT, the time cleared. Only a SCHEDULED post has one to cancel. */
export async function DELETE(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const loaded = await loadSendable(ctx);
  if ("error" in loaded) return loaded.error;
  const { id, post } = loaded;
  if (post.status !== "SCHEDULED") {
    return NextResponse.json({ error: "仅已排期的内容可取消排期" }, { status: 400 });
  }

  // Conditional on still being SCHEDULED: the cron picking it up this very minute wins.
  const { count } = await prisma.post.updateMany({
    where: { id, status: "SCHEDULED", deletedAt: null },
    data: { status: "DRAFT", scheduledAt: null },
  });
  if (count !== 1) {
    return NextResponse.json({ error: "帖子状态刚刚发生了变化，请刷新后重试" }, { status: 409 });
  }
  await prisma.postLog.create({
    data: {
      postId: id,
      action: "UNSCHEDULE",
      outcome: "SUCCESS",
      errorMessage: post.scheduledAt ? `原定 ${formatInAppZ(post.scheduledAt)}` : undefined,
    },
  });

  return NextResponse.json({ ok: true });
}
