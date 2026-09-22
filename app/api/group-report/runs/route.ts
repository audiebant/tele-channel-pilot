// Create a group-report run: import raw chat text through the manual
// MessageSource, persist GroupMessage rows + a GroupReport (IMPORTED) in one
// transaction. sourceMessageIds are the inserted rows' ids, stringified.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import { getMessageSource } from "@/lib/group-report/sources";

const Body = z.object({ raw: z.string().min(1).max(200_000) });

export async function POST(req: NextRequest) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "需要 raw 文本（上限 200KB）" }, { status: 400 });
  }

  let messages;
  try {
    messages = await getMessageSource("manual").fetch({ kind: "manual", raw: parsed.data.raw });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "导入解析失败" },
      { status: 400 },
    );
  }

  const report = await prisma.$transaction(async (tx) => {
    const created = await tx.groupMessage.createManyAndReturn({
      data: messages.map((m) => ({
        source: "manual",
        sender: m.sender,
        sentAt: m.sentAt,
        text: m.text,
        raw: m.raw as Prisma.InputJsonValue | undefined,
      })),
    });
    return tx.groupReport.create({
      data: {
        source: "manual",
        sourceMessageIds: created.map((c) => c.id.toString()),
      },
    });
  });

  return NextResponse.json({ id: report.id.toString() }, { status: 201 });
}
