// Templates: list + create. A template captures a post's content/media/buttons
// for reuse (editors see their own; admins see all).

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import { tiptapToPlainText, type TiptapDoc } from "@/lib/telegram/html-serializer";
import type { Prisma } from "@prisma/client";

export async function GET() {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const templates = await prisma.template.findMany({
    where: user.role === "ADMIN" ? {} : { authorId: BigInt(user.sub) },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });
  return NextResponse.json({
    templates: templates.map((t) => ({
      id: t.id.toString(),
      label: t.label,
      snippet: tiptapToPlainText(t.contentJson as unknown as TiptapDoc).slice(0, 80),
      mediaCount: Array.isArray(t.mediaJson) ? t.mediaJson.length : 0,
      updatedAt: t.updatedAt,
    })),
  });
}

const Body = z.object({
  label: z.string().min(1).max(60),
  contentJson: z.unknown(),
  mediaJson: z
    .array(z.object({ key: z.string(), type: z.enum(["image", "video"]) }))
    .optional(),
  buttonsJson: z
    .array(z.array(z.object({ text: z.string(), url: z.string() })))
    .nullable()
    .optional(),
});

export async function POST(req: NextRequest) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "参数错误" }, { status: 400 });
  }
  const t = await prisma.template.create({
    data: {
      label: parsed.data.label,
      contentJson: parsed.data.contentJson as Prisma.InputJsonValue,
      mediaJson: (parsed.data.mediaJson ?? []) as Prisma.InputJsonValue,
      buttonsJson: (parsed.data.buttonsJson ?? null) as Prisma.InputJsonValue,
      authorId: BigInt(user.sub),
    },
  });
  return NextResponse.json({ ok: true, id: t.id.toString() }, { status: 201 });
}
