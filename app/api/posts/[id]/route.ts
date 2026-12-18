// Single post: read / update content / soft-delete.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import type { Prisma } from "@prisma/client";

async function loadOwned(id: bigint, telegramId: bigint, isAdmin: boolean) {
  const post = await prisma.post.findUnique({ where: { id } });
  if (!post || post.deletedAt) return null;
  if (!isAdmin && post.authorId !== telegramId) return null;
  return post;
}

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = BigInt((await ctx.params).id);

  const post = await loadOwned(id, BigInt(user.sub), user.role === "ADMIN");
  if (!post) return NextResponse.json({ error: "not found" }, { status: 404 });

  return NextResponse.json({
    id: post.id.toString(),
    status: post.status,
    contentJson: post.contentJson,
    mediaJson: post.mediaJson,
    buttonsJson: post.buttonsJson,
    messageIds: post.telegramMessageIds.map(String),
    scheduledAt: post.scheduledAt,
    publishedAt: post.publishedAt,
    updatedAt: post.updatedAt,
  });
}

const PutBody = z.object({
  contentJson: z.unknown(),
  mediaJson: z
    .array(z.object({ key: z.string(), type: z.enum(["image", "video"]) }))
    .optional(),
  buttonsJson: z
    .array(z.array(z.object({ text: z.string(), url: z.string() })))
    .nullable()
    .optional(),
  channelId: z.number().int().nullable().optional(),
  /**
   * Optimistic concurrency: the `updatedAt` the caller last read. The save only
   * lands while the row is still there — someone else's save in between answers
   * 409 instead of being overwritten. Omitted = save unconditionally.
   */
  updatedAt: z.string().optional(),
});

export async function PUT(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = BigInt((await ctx.params).id);

  const post = await loadOwned(id, BigInt(user.sub), user.role === "ADMIN");
  if (!post) return NextResponse.json({ error: "not found" }, { status: 404 });

  const parsed = PutBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "参数错误" }, { status: 400 });
  }

  const expectedAt =
    parsed.data.updatedAt === undefined ? null : new Date(parsed.data.updatedAt);
  if (expectedAt && Number.isNaN(expectedAt.getTime())) {
    return NextResponse.json({ error: "参数错误" }, { status: 400 });
  }

  const data: Prisma.PostUpdateInput = {};
  if (parsed.data.contentJson !== undefined) {
    data.contentJson = parsed.data.contentJson as Prisma.InputJsonValue;
  }
  if (parsed.data.mediaJson !== undefined) {
    data.mediaJson = parsed.data.mediaJson as Prisma.InputJsonValue;
  }
  if (parsed.data.buttonsJson !== undefined) {
    data.buttonsJson = parsed.data.buttonsJson as Prisma.InputJsonValue;
  }
  if (parsed.data.channelId !== undefined) {
    data.channel =
      parsed.data.channelId === null
        ? { disconnect: true }
        : { connect: { id: parsed.data.channelId } };
  }

  let saved: { updatedAt: Date };
  try {
    saved = await prisma.post.update({
      where: expectedAt ? { id, updatedAt: expectedAt } : { id },
      data,
      select: { updatedAt: true },
    });
  } catch (e) {
    if ((e as { code?: string }).code !== "P2025") throw e;
    // Nothing matched the precondition: gone, or moved on since the caller read it.
    const current = await prisma.post.findUnique({
      where: { id },
      select: { deletedAt: true, updatedAt: true },
    });
    if (!current || current.deletedAt) {
      return NextResponse.json({ error: "not found" }, { status: 404 });
    }
    return NextResponse.json(
      { error: "内容已在别处被修改", updatedAt: current.updatedAt.toISOString() },
      { status: 409 },
    );
  }
  return NextResponse.json({ ok: true, updatedAt: saved.updatedAt.toISOString() });
}

export async function DELETE(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = BigInt((await ctx.params).id);

  const post = await loadOwned(id, BigInt(user.sub), user.role === "ADMIN");
  if (!post) return NextResponse.json({ error: "not found" }, { status: 404 });

  await prisma.post.update({ where: { id }, data: { deletedAt: new Date() } });
  return NextResponse.json({ ok: true });
}
