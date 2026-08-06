// Posts list + create-draft.

import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import type { Prisma } from "@prisma/client";

const EMPTY_DOC = { type: "doc", content: [{ type: "paragraph" }] };

export async function GET(req: NextRequest) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const status = req.nextUrl.searchParams.get("status");
  const channel = req.nextUrl.searchParams.get("channel");
  const channelId = channel ? Number(channel) : null;
  const where: Prisma.PostWhereInput = {
    deletedAt: null,
    ...(user.role !== "ADMIN" ? { authorId: BigInt(user.sub) } : {}),
    ...(status ? { status: status as Prisma.EnumPostStatusFilter } : {}),
    ...(channelId ? { channelId } : {}),
  };

  const posts = await prisma.post.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: { author: { select: { name: true } } },
    take: 100,
  });

  return NextResponse.json({
    posts: posts.map((p) => ({
      id: p.id.toString(),
      status: p.status,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      publishedAt: p.publishedAt,
      authorName: p.author.name,
    })),
  });
}

export async function POST(req: NextRequest) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as {
    contentJson?: unknown;
    mediaJson?: unknown;
  };

  const post = await prisma.post.create({
    data: {
      authorId: BigInt(user.sub),
      contentJson: (body.contentJson ?? EMPTY_DOC) as Prisma.InputJsonValue,
      mediaJson: (body.mediaJson ?? []) as Prisma.InputJsonValue,
      status: "DRAFT",
    },
  });

  return NextResponse.json({ id: post.id.toString() }, { status: 201 });
}
