// SourceConfig CRUD (list + create). Collection credentials live here — a
// separate trust domain from BotConfig; the token is AES-256-GCM encrypted at
// rest and never returned by the API. Mutations are ADMIN-only.

import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireUser } from "@/lib/auth/guards";
import { encryptToken } from "@/lib/crypto";

const Body = z.object({
  label: z.string().trim().min(1).max(50),
  botToken: z.string().trim().min(10),
  chatId: z
    .string()
    .trim()
    .regex(/^-?\d+$/, "chatId 需为数字（如 -1001234）")
    .optional()
    .or(z.literal("")),
});

export async function GET() {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const rows = await prisma.sourceConfig.findMany({ orderBy: { createdAt: "desc" } });
  return NextResponse.json({
    sources: rows.map((r) => ({
      id: r.id.toString(),
      label: r.label,
      source: r.source,
      chatId: r.chatId,
      groupTitle: r.groupTitle,
      enabled: r.enabled,
      registeredAt: r.registeredAt?.toISOString() ?? null,
      lastError: r.lastError,
    })),
  });
}

export async function POST(req: NextRequest) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json(
      { error: `参数错误：${issue.path.join(".")} ${issue.message}` },
      { status: 400 },
    );
  }

  const created = await prisma.sourceConfig.create({
    data: {
      label: parsed.data.label,
      botTokenEnc: encryptToken(parsed.data.botToken),
      secretToken: randomBytes(24).toString("hex"),
      chatId: parsed.data.chatId || null,
      source: "telegram-bot",
    },
  });

  return NextResponse.json(
    { id: created.id.toString(), webhookPath: `/api/group-report/webhook/${created.id}` },
    { status: 201 },
  );
}
